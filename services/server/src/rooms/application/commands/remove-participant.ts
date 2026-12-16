import {
  ParticipantStatus,
  type ParticipantRecord,
} from '../../domain/participant/participant';
import type { RoomRecord } from '../../domain/room/room-status';
import type { RoomScheduleTransaction } from '../ports/room-schedule.port';

export async function removeParticipant(
  transaction: RoomScheduleTransaction,
  room: RoomRecord,
  participant: ParticipantRecord,
  status: ParticipantStatus.LEFT | ParticipantStatus.REMOVED
) {
  const now = new Date();
  const changedParticipant = await transaction.participants.save({
    ...participant,
    status,
    recoveryHash: null,
    recoveryExpiresAt: null,
    tokenRevokedAt: now,
    updatedAt: now,
  });
  const changedRoom = await transaction.invalidateSchedule(room);
  return { participant: changedParticipant, roomStatus: changedRoom.status };
}
