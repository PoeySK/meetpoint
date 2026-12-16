import type { CandidateRecord } from '../../domain/candidate/candidate';
import { isActiveParticipant } from '../../../rooms/domain/participant/participant';
import {
  RoomStatus,
  type RoomRecord,
} from '../../../rooms/domain/room/room-status';
import type { SchedulingRepositories } from '../ports/scheduling-persistence.port';
import { resolveParticipantStatus } from './participant-status';

export async function reconcileParticipantStatusesAfterCandidateChange(
  repositories: SchedulingRepositories,
  roomId: string,
  activeCandidates: CandidateRecord[],
  now: Date
): Promise<void> {
  const activeParticipants = (
    await repositories.participants.findByRoomId(roomId)
  ).filter(isActiveParticipant);
  const responses = await repositories.responses.findByRoomId(roomId);

  for (const participant of activeParticipants) {
    const nextStatus = resolveParticipantStatus(
      participant.id,
      activeCandidates,
      responses
    );
    if (participant.status === nextStatus) {
      continue;
    }

    await repositories.participants.save({
      ...participant,
      status: nextStatus,
      updatedAt: now,
    });
  }
}

export function reopenRoomAfterCandidateChange(
  room: RoomRecord,
  now: Date
): RoomRecord {
  return {
    ...room,
    status:
      room.status === RoomStatus.DRAFT || room.status === RoomStatus.CALCULATED
        ? RoomStatus.OPEN
        : room.status,
    updatedAt: now,
  };
}
