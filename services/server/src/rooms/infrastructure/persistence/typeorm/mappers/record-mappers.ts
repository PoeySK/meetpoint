import { Participant } from '../entities/participant.entity';
import { Room } from '../entities/room.entity';
import type { ParticipantRecord } from '../../../../domain/participant/participant';
import type { RoomRecord } from '../../../../domain/room/room-status';

export function toRoomRecord(entity: Room): RoomRecord {
  return {
    id: entity.id,
    roomCode: entity.roomCode,
    title: entity.title,
    timezone: entity.timezone,
    status: entity.status,
    hostParticipantId: entity.hostParticipantId,
    maxParticipants: entity.maxParticipants,
    latestScoreResultId: entity.latestScoreResultId,
    currentDecisionId: entity.currentDecisionId,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
  };
}

export function toRoomEntity(record: RoomRecord): Room {
  return Object.assign(new Room(), record);
}

export function toParticipantRecord(entity: Participant): ParticipantRecord {
  return {
    id: entity.id,
    roomId: entity.roomId,
    displayName: entity.displayName,
    role: entity.role,
    status: entity.status,
    recoveryHash: entity.recoveryHash,
    recoveryExpiresAt: entity.recoveryExpiresAt,
    tokenHash: entity.tokenHash,
    tokenExpiresAt: entity.tokenExpiresAt,
    tokenRevokedAt: entity.tokenRevokedAt,
    joinedAt: entity.joinedAt,
    updatedAt: entity.updatedAt,
  };
}

export function toParticipantEntity(record: ParticipantRecord): Participant {
  return Object.assign(new Participant(), record);
}
