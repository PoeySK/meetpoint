import { Inject, Injectable } from '@nestjs/common';
import type {
  RoomSchedulePort,
  RoomScheduleTransaction,
} from '../../rooms/application/ports/room-schedule.port';
import {
  SCHEDULING_PERSISTENCE,
  type SchedulingPersistencePort,
  type SchedulingRepositories,
} from './ports/scheduling-persistence.port';
import { invalidateScheduleAfterParticipantRemoval } from './room-score-state';

@Injectable()
export class RoomScheduling implements RoomSchedulePort {
  constructor(
    @Inject(SCHEDULING_PERSISTENCE)
    private readonly persistence: SchedulingPersistencePort
  ) {}

  transaction<T>(
    work: (transaction: RoomScheduleTransaction) => Promise<T>
  ): Promise<T> {
    return this.persistence.transaction((repositories) =>
      work({
        rooms: repositories.rooms,
        participants: repositories.participants,
        getSchedule: (roomId, participantId) =>
          getSchedule(repositories, roomId, participantId),
        invalidateSchedule: (room) =>
          invalidateScheduleAfterParticipantRemoval(repositories, room),
      })
    );
  }
}

async function getSchedule(
  { candidates, responses, conditions }: SchedulingRepositories,
  roomId: string,
  participantId: string
) {
  const activeCandidates = await candidates.findByRoomId(roomId, {
    activeOnly: true,
    ordered: true,
  });
  const activeCandidateIds = new Set(
    activeCandidates.map((candidate) => candidate.id)
  );
  const currentParticipantResponses = await responses.findByRoomId(roomId);
  const responseByCandidateId = new Map(
    currentParticipantResponses
      .filter(
        (response) =>
          response.roomId === roomId &&
          response.participantId === participantId &&
          activeCandidateIds.has(response.candidateId)
      )
      .map((response) => [response.candidateId, response])
  );
  const myResponses = activeCandidates.flatMap((candidate) => {
    const response = responseByCandidateId.get(candidate.id);
    return response ? [response] : [];
  });
  const myCondition = await conditions.findByParticipantId(
    roomId,
    participantId
  );

  return { candidates: activeCandidates, myResponses, myCondition };
}
