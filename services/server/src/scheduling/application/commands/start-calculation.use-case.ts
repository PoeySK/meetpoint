import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { createRequestId } from '../../../common/request-id';
import {
  ParticipantRole,
  isActiveParticipant,
} from '../../../rooms/domain/participant/participant';
import { RoomStatus } from '../../../rooms/domain/room/room-status';
import {
  ROOM_ACCESS,
  type RoomAccessPort,
} from '../../../rooms/application/ports/room-access.port';
import {
  SCHEDULING_PERSISTENCE,
  type SchedulingPersistencePort,
} from '../ports/scheduling-persistence.port';
import {
  CALCULATION_POLICY_VERSION,
  CALCULATION_SCORING_PROFILE,
} from '../../domain/calculation/calculation-policy';
import {
  createPendingScoreResult,
  createSolverSnapshot,
} from './calculation-snapshot';
import { CalculationJobStatus } from '../../domain/calculation/calculation-job';
import { CalculationJobRunner } from '../calculation-job.runner';
import {
  CALCULATION_QUEUE,
  type CalculationQueuePort,
} from '../ports/calculation-queue.port';

@Injectable()
export class StartCalculationUseCase {
  constructor(
    @Inject(SCHEDULING_PERSISTENCE)
    private readonly persistence: SchedulingPersistencePort,
    @Inject(ROOM_ACCESS) private readonly access: RoomAccessPort,
    private readonly calculationJobRunner: CalculationJobRunner,
    @Inject(CALCULATION_QUEUE) private readonly queue: CalculationQueuePort
  ) {}

  async execute(
    roomId: string,
    accessToken: string | undefined,
    input: unknown
  ) {
    const actor = await this.access.authorize(roomId, accessToken);
    if (actor.participant.role !== ParticipantRole.HOST) {
      throw new ForbiddenException('HOST_ONLY');
    }

    const clientRequestId = this.validateClientRequestId(input);
    const requestId = createRequestId();
    const prepared = await this.persistence.transaction(
      async (repositories) => {
        const {
          rooms,
          participants,
          candidates,
          responses,
          conditions,
          scoreResults,
          calculationJobs,
        } = repositories;
        const room = await rooms.findById(roomId, { lock: true });
        if (!room) {
          throw new NotFoundException('RESOURCE_NOT_FOUND');
        }

        const existing = await scoreResults.findByRoomAndClientRequestId(
          roomId,
          clientRequestId
        );
        if (existing) {
          return { scoreResult: existing, created: false };
        }
        if (room.status === RoomStatus.CALCULATING) {
          throw new ConflictException('CALCULATION_IN_PROGRESS');
        }
        if (
          room.status !== RoomStatus.OPEN &&
          room.status !== RoomStatus.CALCULATED
        ) {
          throw new ConflictException('ROOM_STATE_CONFLICT');
        }

        const activeParticipants = (
          await participants.findByRoomId(room.id)
        ).filter(isActiveParticipant);
        if (activeParticipants.length < 3 || activeParticipants.length > 6) {
          throw new UnprocessableEntityException(
            'PARTICIPANT_COUNT_OUT_OF_RANGE'
          );
        }

        const activeCandidates = await candidates.findByRoomId(room.id, {
          activeOnly: true,
          ordered: true,
        });
        if (activeCandidates.length < 2 || activeCandidates.length > 5) {
          throw new UnprocessableEntityException('NO_ACTIVE_CANDIDATES');
        }

        const participantConditions = await conditions.findByRoomId(room.id);
        const snapshot = createSolverSnapshot(
          requestId,
          room,
          activeParticipants,
          activeCandidates,
          await responses.findByRoomId(room.id),
          participantConditions,
          CALCULATION_POLICY_VERSION,
          CALCULATION_SCORING_PROFILE
        );
        const scoreResult = createPendingScoreResult(snapshot, clientRequestId);

        await rooms.save({
          ...room,
          status: RoomStatus.CALCULATING,
          latestScoreResultId: scoreResult.id,
          updatedAt: new Date(),
        });
        const savedScoreResult = await scoreResults.save(scoreResult);
        const job = await calculationJobs.save({
          id: randomUUID(),
          roomId: room.id,
          scoreResultId: savedScoreResult.id,
          snapshot,
          status: CalculationJobStatus.REQUESTED,
          attemptCount: 0,
          maxAttempts: this.readPositiveIntegerEnv(
            'CALCULATION_JOB_MAX_ATTEMPTS',
            3
          ),
          nextAttemptAt: new Date(),
          lockedAt: null,
          lastError: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          completedAt: null,
        });
        // An unconfirmed delivery must roll back the job and the room change.
        // A delivery that arrives before commit is retried by the consumer.
        if (process.env.VERCEL === '1') await this.queue.publish(job.id);
        return { scoreResult: savedScoreResult, created: true };
      }
    );

    if (prepared.created && process.env.VERCEL !== '1') {
      this.calculationJobRunner.trigger();
    }

    return {
      requestId,
      scoreResult: prepared.scoreResult,
    };
  }

  private validateClientRequestId(input: unknown): string {
    const candidate = input as
      | {
          clientRequestId?: unknown;
        }
      | null
      | undefined;
    const clientRequestId =
      typeof candidate?.clientRequestId === 'string'
        ? candidate.clientRequestId.trim()
        : '';
    if (!clientRequestId || clientRequestId.length > 128) {
      throw new BadRequestException('VALIDATION_ERROR');
    }
    return clientRequestId;
  }

  private readPositiveIntegerEnv(name: string, fallback: number): number {
    const value = Number(process.env[name]);
    return Number.isInteger(value) && value > 0 ? value : fallback;
  }
}
