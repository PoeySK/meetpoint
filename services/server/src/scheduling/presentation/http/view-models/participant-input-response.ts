import { createRequestId } from '../../../../common/request-id';
import type { ParticipantConditionRecord } from '../../../domain/participant-condition/participant-condition';
import {
  type ParticipantResponseRecord,
  ParticipantResponseStatus,
  type AvailabilityStatus,
  type TravelBurden,
} from '../../../domain/participant-response/participant-response';
import type { ParticipantStatus } from '../../../../rooms/domain/participant/participant';

export interface ParticipantResponsePayload {
  id: string;
  participantId: string;
  candidateId: string;
  availabilityStatus: AvailabilityStatus;
  travelBurden: TravelBurden;
  note: string | null;
  status: ParticipantResponseStatus;
  submittedAt: Date;
  updatedAt: Date;
}

export interface UpsertedParticipantResponse {
  requestId: string;
  response: ParticipantResponsePayload;
  participantStatus: ParticipantStatus;
  scoreResultStatus: 'STALE';
}

export interface ParticipantConditionPayload {
  participantId: string;
  availabilityWindows: Array<{
    startsAt: string;
    endsAt: string;
  }>;
  maxBudgetKrw: number | null;
  preferences: {
    requiredTags: string[];
    preferredTags: string[];
    avoidTags: string[];
  };
  submittedAt: Date;
  updatedAt: Date;
}

export interface UpsertedParticipantCondition {
  requestId: string;
  participantId: string;
  condition: ParticipantConditionPayload;
  participantStatus: ParticipantStatus;
  scoreResultStatus: 'STALE';
}

export type UpsertedParticipantResponseResult = {
  response: ParticipantResponseRecord;
  participantStatus: ParticipantStatus;
  scoreResultStatus: 'STALE';
};

export type UpsertedParticipantConditionResult = {
  condition: ParticipantConditionRecord;
  participantStatus: ParticipantStatus;
  scoreResultStatus: 'STALE';
};

export function toParticipantResponsePayload(
  response: ParticipantResponseRecord
): ParticipantResponsePayload {
  return {
    id: response.id,
    participantId: response.participantId,
    candidateId: response.candidateId,
    availabilityStatus: response.availabilityStatus,
    travelBurden: response.travelBurden,
    note: response.note,
    status: response.status,
    submittedAt: response.submittedAt,
    updatedAt: response.updatedAt,
  };
}

export function toParticipantConditionPayload(
  condition: ParticipantConditionRecord
): ParticipantConditionPayload {
  return {
    participantId: condition.participantId,
    availabilityWindows: condition.availabilityWindows.map((window) => ({
      ...window,
    })),
    maxBudgetKrw: condition.maxBudgetKrw,
    preferences: {
      requiredTags: [...condition.preferences.requiredTags],
      preferredTags: [...condition.preferences.preferredTags],
      avoidTags: [...condition.preferences.avoidTags],
    },
    submittedAt: condition.submittedAt,
    updatedAt: condition.updatedAt,
  };
}

export function toUpsertedParticipantResponse(
  result: UpsertedParticipantResponseResult
): UpsertedParticipantResponse {
  return {
    requestId: createRequestId(),
    response: toParticipantResponsePayload(result.response),
    participantStatus: result.participantStatus,
    scoreResultStatus: result.scoreResultStatus,
  };
}

export function toUpsertedParticipantCondition(
  result: UpsertedParticipantConditionResult
): UpsertedParticipantCondition {
  return {
    requestId: createRequestId(),
    participantId: result.condition.participantId,
    condition: toParticipantConditionPayload(result.condition),
    participantStatus: result.participantStatus,
    scoreResultStatus: result.scoreResultStatus,
  };
}
