import { createRequestId } from '../../../../common/request-id';
import type {
  CandidateRecord,
  CandidatePlace,
  CandidateStatus,
  CandidateTime,
} from '../../../domain/candidate/candidate';

export interface CandidatePayload {
  id: string;
  roomId: string;
  displayOrder: number;
  status: CandidateStatus;
  time: CandidateTime;
  place: CandidatePlace;
  estimatedCostPerPersonKrw: number;
  tags: string[];
  version: number;
  archivedAt: Date | null;
}

export function toCandidatePayload(
  candidate: CandidateRecord
): CandidatePayload {
  return {
    id: candidate.id,
    roomId: candidate.roomId,
    displayOrder: candidate.displayOrder,
    status: candidate.status,
    time: candidate.time,
    place: candidate.place,
    estimatedCostPerPersonKrw: candidate.estimatedCostPerPersonKrw,
    tags: candidate.tags,
    version: candidate.version,
    archivedAt: candidate.archivedAt,
  };
}

export interface CreatedCandidateResponse {
  requestId: string;
  candidate: CandidatePayload;
}

export interface CandidateMutationResponse {
  requestId: string;
  candidate: CandidatePayload;
  scoreResultStatus: 'STALE';
}

export type CreatedCandidateResult = {
  candidate: CandidateRecord;
};

export type CandidateMutationResult = {
  candidate: CandidateRecord;
  scoreResultStatus: 'STALE';
};

export function toCreatedCandidateResponse(
  result: CreatedCandidateResult
): CreatedCandidateResponse {
  return {
    requestId: createRequestId(),
    candidate: toCandidatePayload(result.candidate),
  };
}

export function toUpdatedCandidateResponse(
  result: CandidateMutationResult
): CandidateMutationResponse {
  return {
    requestId: createRequestId(),
    candidate: toCandidatePayload(result.candidate),
    scoreResultStatus: result.scoreResultStatus,
  };
}

export function toArchivedCandidateResponse(
  result: CandidateMutationResult
): CandidateMutationResponse {
  return {
    requestId: createRequestId(),
    candidate: toCandidatePayload(result.candidate),
    scoreResultStatus: result.scoreResultStatus,
  };
}
