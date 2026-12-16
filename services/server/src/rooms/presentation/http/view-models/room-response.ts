import { createRequestId } from '../../../../common/request-id';
import type { RoomSchedule } from '../../../application/ports/room-schedule.port';
import type { ParticipantRecord } from '../../../domain/participant/participant';
import { type RoomRecord, RoomStatus } from '../../../domain/room/room-status';
import {
  toCandidatePayload,
  type CandidatePayload,
} from '../../../../scheduling/presentation/http/view-models/candidate-response';
import {
  type ParticipantResponsePayload,
  type ParticipantConditionPayload,
  toParticipantResponsePayload,
  toParticipantConditionPayload,
} from '../../../../scheduling/presentation/http/view-models/participant-input-response';
import {
  ParticipantRole,
  ParticipantStatus,
} from '../../../domain/participant/participant';

export interface PublicParticipant {
  id: string;
  displayName: string;
  role: ParticipantRole;
  status: ParticipantStatus;
}

export interface RoomPayload {
  id: string;
  roomCode: string;
  title: string;
  timezone: string;
  status: RoomStatus;
  hostParticipantId: string;
  maxParticipants: number;
  latestScoreResultId: string | null;
  currentDecisionId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreatedRoomResponse {
  recovery: { code: string; expiresAt: Date };
  requestId: string;
  room: RoomPayload;
  hostParticipant: PublicParticipant;
  access: {
    hostToken: string;
    inviteUrl: string;
  };
}

export interface RoomDetailsResponse {
  requestId: string;
  room: RoomPayload;
  hostParticipant: PublicParticipant;
  currentParticipant: PublicParticipant;
  participants: PublicParticipant[];
  candidates: CandidatePayload[];
  myResponses: ParticipantResponsePayload[];
  myCondition: ParticipantConditionPayload | null;
  latestScoreResult: null;
  decision: null;
}

export interface ParticipantLifecycleResponse {
  requestId: string;
  participant: PublicParticipant;
  roomStatus: RoomStatus;
}

export type CreatedRoomResult = {
  recovery: { code: string; expiresAt: Date };
  room: RoomRecord;
  participant: ParticipantRecord;
  hostToken: string;
  inviteUrl: string;
};

export type JoinedParticipantResult = {
  recovery: { code: string; expiresAt: Date };
  room: RoomRecord;
  participant: ParticipantRecord;
  participantToken: string;
};

export type RoomDetailsResult = RoomSchedule & {
  room: RoomRecord;
  hostParticipant: ParticipantRecord;
  currentParticipant: ParticipantRecord;
  participants: ParticipantRecord[];
};

export type ParticipantLifecycleResult = {
  participant: ParticipantRecord;
  roomStatus: RoomStatus;
};

export interface JoinedParticipantResponse {
  recovery: { code: string; expiresAt: Date };
  requestId: string;
  room: {
    id: string;
    roomCode: string;
    status: RoomStatus;
  };
  participant: PublicParticipant;
  access: {
    participantToken: string;
  };
}

export function toRoomPayload(room: RoomRecord): RoomPayload {
  return {
    id: room.id,
    roomCode: room.roomCode,
    title: room.title,
    timezone: room.timezone,
    status: room.status,
    hostParticipantId: room.hostParticipantId,
    maxParticipants: room.maxParticipants,
    latestScoreResultId: room.latestScoreResultId,
    currentDecisionId: room.currentDecisionId,
    createdAt: room.createdAt,
    updatedAt: room.updatedAt,
  };
}

export function toPublicParticipant(
  participant: ParticipantRecord
): PublicParticipant {
  return {
    id: participant.id,
    displayName: participant.displayName,
    role: participant.role,
    status: participant.status,
  };
}

export function toCreatedRoomResponse(
  result: CreatedRoomResult
): CreatedRoomResponse {
  return {
    recovery: result.recovery,
    requestId: createRequestId(),
    room: toRoomPayload(result.room),
    hostParticipant: toPublicParticipant(result.participant),
    access: {
      hostToken: result.hostToken,
      inviteUrl: result.inviteUrl,
    },
  };
}

export function toJoinedParticipantResponse(
  result: JoinedParticipantResult
): JoinedParticipantResponse {
  return {
    recovery: result.recovery,
    requestId: createRequestId(),
    room: {
      id: result.room.id,
      roomCode: result.room.roomCode,
      status: result.room.status,
    },
    participant: toPublicParticipant(result.participant),
    access: {
      participantToken: result.participantToken,
    },
  };
}

export function toRoomDetailsResponse(
  result: RoomDetailsResult
): RoomDetailsResponse {
  return {
    requestId: createRequestId(),
    room: toRoomPayload(result.room),
    hostParticipant: toPublicParticipant(result.hostParticipant),
    currentParticipant: toPublicParticipant(result.currentParticipant),
    participants: result.participants.map(toPublicParticipant),
    candidates: result.candidates.map(toCandidatePayload),
    myResponses: result.myResponses.map(toParticipantResponsePayload),
    myCondition: result.myCondition
      ? toParticipantConditionPayload(result.myCondition)
      : null,
    latestScoreResult: null,
    decision: null,
  };
}

export function toParticipantLifecycleResponse(
  result: ParticipantLifecycleResult
): ParticipantLifecycleResponse {
  return {
    requestId: createRequestId(),
    participant: toPublicParticipant(result.participant),
    roomStatus: result.roomStatus,
  };
}
