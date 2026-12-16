import type {
  ScoreResultCoverage,
  ScoreResultCandidate,
} from '../calculation/score-result';
import {
  ParticipantResponseStatus,
  type ParticipantResponseRecord,
} from '../participant-response/participant-response';

export enum DecisionStatus {
  CONFIRMED = 'CONFIRMED',
  REOPENED = 'REOPENED',
  SUPERSEDED = 'SUPERSEDED',
}

export interface DecisionRecord {
  id: string;
  roomId: string;
  candidateId: string;
  scoreResultId: string;
  decidedByParticipantId: string;
  status: DecisionStatus;
  acknowledgeIssues: boolean;
  decisionNote: string | null;
  confirmedAt: Date;
  replacedDecisionId: string | null;
  reopenedAt: Date | null;
  reopenReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export function hasCompleteCoverage(
  coverage: ScoreResultCoverage,
  participantCount: number,
  candidateCount: number
): boolean {
  const expected = participantCount * candidateCount;
  return (
    coverage.totalParticipants === participantCount &&
    coverage.respondedParticipants === participantCount &&
    coverage.expectedResponses === expected &&
    coverage.submittedResponses === expected
  );
}

export function hasAllSubmissions(
  participants: { id: string }[],
  candidates: { id: string }[],
  responses: ParticipantResponseRecord[]
): boolean {
  const activeParticipantIds = new Set(
    participants.map((participant) => participant.id)
  );
  const activeCandidateIds = new Set(
    candidates.map((candidate) => candidate.id)
  );
  const submittedResponseKeys = new Set<string>();
  for (const response of responses) {
    if (
      response.status === ParticipantResponseStatus.SUBMITTED &&
      activeParticipantIds.has(response.participantId) &&
      activeCandidateIds.has(response.candidateId)
    ) {
      submittedResponseKeys.add(
        `${response.participantId}:${response.candidateId}`
      );
    }
  }

  return submittedResponseKeys.size === participants.length * candidates.length;
}

export function hasRequiredAcknowledgement(
  candidate: ScoreResultCandidate,
  warnings: string[],
  input: Pick<DecisionRecord, 'acknowledgeIssues' | 'decisionNote'>
): boolean {
  if (candidate.matchLevel === 'FULL' && !warnings.includes('LOW_SCORE'))
    return true;
  return (
    input.acknowledgeIssues &&
    !!input.decisionNote &&
    input.decisionNote.length <= 300
  );
}
