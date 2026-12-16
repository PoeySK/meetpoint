import {
  CalculationJobStatus,
  type CalculationJobRecord,
} from '../domain/calculation/calculation-job';
import {
  ScoreResultStatus,
  type ScoreResultError,
} from '../domain/calculation/score-result';
import { RoomStatus } from '../../rooms/domain/room/room-status';
import type { SchedulingPersistencePort } from './ports/scheduling-persistence.port';
import type { SolverResponsePayload } from './ports/solver-contract';

type CalculationOutcome =
  | { response: SolverResponsePayload }
  | { error: ScoreResultError; retryDelayMs: number };

export async function saveCalculationOutcome(
  persistence: SchedulingPersistencePort,
  job: CalculationJobRecord,
  outcome: CalculationOutcome
) {
  const now = new Date();
  await persistence.transaction(
    async ({ calculationJobs, scoreResults, rooms }) => {
      const currentJob = await calculationJobs.findById(job.id, { lock: true });
      if (!isCurrentClaim(currentJob, job)) return;
      const scoreResult = await scoreResults.findById(job.scoreResultId, {
        lock: true,
      });
      if (!scoreResult) return;

      if ('response' in outcome) {
        const { response } = outcome;
        await scoreResults.save({
          ...scoreResult,
          status: ScoreResultStatus.COMPLETED,
          recommendationStatus: response.recommendationStatus,
          recommendationWarnings: response.recommendationWarnings,
          coverage: response.coverage,
          ranking: response.ranking,
          candidates: response.candidates,
          metadata: response.metadata,
          error: null,
          completedAt: now,
        });
        await calculationJobs.save({
          ...currentJob,
          status: CalculationJobStatus.COMPLETED,
          lockedAt: null,
          lastError: null,
          completedAt: now,
          updatedAt: now,
        });
      } else {
        const { error, retryDelayMs } = outcome;
        const failure = {
          code: error.code,
          message: error.message,
          retryable: error.retryable,
          details: error.details,
        };
        const willRetry =
          error.retryable && currentJob.attemptCount < currentJob.maxAttempts;
        if (willRetry) {
          const retryAt = new Date(now.getTime() + retryDelayMs);
          await calculationJobs.save({
            ...currentJob,
            status: CalculationJobStatus.REQUESTED,
            lockedAt: null,
            nextAttemptAt: retryAt,
            lastError: failure,
            updatedAt: now,
          });
          await scoreResults.save({
            ...scoreResult,
            status: ScoreResultStatus.REQUESTED,
            error: failure,
          });
          return;
        }

        await calculationJobs.save({
          ...currentJob,
          status: CalculationJobStatus.FAILED,
          lockedAt: null,
          lastError: failure,
          completedAt: now,
          updatedAt: now,
        });
        await scoreResults.save({
          ...scoreResult,
          status: ScoreResultStatus.FAILED,
          error: failure,
          completedAt: now,
        });
      }
      const room = await rooms.findById(job.roomId, { lock: true });
      if (
        room &&
        room.status === RoomStatus.CALCULATING &&
        room.latestScoreResultId === job.scoreResultId
      ) {
        await rooms.save({
          ...room,
          status:
            'response' in outcome ? RoomStatus.CALCULATED : RoomStatus.OPEN,
          updatedAt: now,
        });
      }
    }
  );
}

function isCurrentClaim(
  currentJob: CalculationJobRecord | null,
  claimedJob: CalculationJobRecord
): currentJob is CalculationJobRecord {
  return (
    currentJob?.status === CalculationJobStatus.RUNNING &&
    currentJob.attemptCount === claimedJob.attemptCount &&
    currentJob.lockedAt?.getTime() === claimedJob.lockedAt?.getTime()
  );
}
