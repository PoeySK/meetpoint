import { createRequestId } from '../../../../common/request-id';
import {
  type ScoreResultRecord,
  type ScoreResultError,
  type ScoreResultMetadata,
  ScoreResultStatus,
  type ScoreResultCoverage,
  type ScoreResultCandidate,
} from '../../../domain/calculation/score-result';

export interface CalculationSummary {
  id: string;
  roomId: string;
  status: ScoreResultStatus;
  policyVersion: string;
  scoringProfile: string;
  createdAt: Date;
}

export interface CalculationPayload extends CalculationSummary {
  inputSnapshotHash: string;
  participantCount: number;
  candidateCount: number;
  metadata: ScoreResultMetadata;
  coverage: ScoreResultCoverage;
  recommendationStatus: string | null;
  recommendationWarnings: string[];
  ranking: string[];
  candidates: ScoreResultCandidate[];
  completedAt: Date | null;
  error?: ScoreResultError;
}

export interface StartCalculationResponse {
  requestId: string;
  calculation: CalculationSummary;
  pollUrl: string;
}

export interface CalculationResponse {
  requestId: string;
  calculation: CalculationPayload;
}

export interface LatestScoreResultResponse {
  requestId: string;
  scoreResult: CalculationPayload;
}

export function toCalculationSummary(
  scoreResult: ScoreResultRecord
): CalculationSummary {
  return {
    id: scoreResult.id,
    roomId: scoreResult.roomId,
    status: scoreResult.status,
    policyVersion: scoreResult.policyVersion,
    scoringProfile: scoreResult.scoringProfile,
    createdAt: scoreResult.createdAt,
  };
}

export function toCalculationPayload(
  scoreResult: ScoreResultRecord
): CalculationPayload {
  const payload: CalculationPayload = {
    ...toCalculationSummary(scoreResult),
    inputSnapshotHash: scoreResult.inputSnapshotHash,
    participantCount: scoreResult.participantCount,
    candidateCount: scoreResult.candidateCount,
    metadata: scoreResult.metadata,
    coverage: scoreResult.coverage,
    recommendationStatus: scoreResult.recommendationStatus,
    recommendationWarnings: scoreResult.recommendationWarnings,
    ranking: scoreResult.ranking,
    candidates: scoreResult.candidates,
    completedAt: scoreResult.completedAt,
  };

  if (scoreResult.error) {
    payload.error = scoreResult.error;
  }

  return payload;
}

export function toStartCalculationResponse(result: {
  requestId: string;
  scoreResult: ScoreResultRecord;
}): StartCalculationResponse {
  return {
    requestId: result.requestId,
    calculation: toCalculationSummary(result.scoreResult),
    pollUrl: `/api/v1/rooms/${encodeURIComponent(result.scoreResult.roomId)}/calculations/${encodeURIComponent(result.scoreResult.id)}`,
  };
}

export function toCalculationResponse(
  scoreResult: ScoreResultRecord
): CalculationResponse {
  return {
    requestId: createRequestId(),
    calculation: toCalculationPayload(scoreResult),
  };
}

export function toLatestScoreResultResponse(
  scoreResult: ScoreResultRecord
): LatestScoreResultResponse {
  return {
    requestId: createRequestId(),
    scoreResult: toCalculationPayload(scoreResult),
  };
}
