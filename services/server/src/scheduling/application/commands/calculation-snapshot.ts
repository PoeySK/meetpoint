import { createHash, randomUUID } from 'node:crypto';
import { createScoringMetadata } from '../../domain/calculation/calculation-policy';
import {
  ScoreResultStatus,
  type ScoreResultRecord,
  type ScoreResultCoverage,
} from '../../domain/calculation/score-result';
import type { CandidateRecord } from '../../domain/candidate/candidate';
import type { ParticipantRecord } from '../../../rooms/domain/participant/participant';
import type { ParticipantConditionRecord } from '../../domain/participant-condition/participant-condition';
import type { ParticipantResponseRecord } from '../../domain/participant-response/participant-response';
import type { RoomRecord } from '../../../rooms/domain/room/room-status';
import {
  isCandidateResponseForSnapshot,
  type SolverSnapshot,
} from '../ports/solver-contract';

export function createSolverSnapshot(
  requestId: string,
  room: RoomRecord,
  participants: ParticipantRecord[],
  candidates: CandidateRecord[],
  responses: ParticipantResponseRecord[],
  conditions: ParticipantConditionRecord[],
  policyVersion: string,
  scoringProfile: string
): SolverSnapshot {
  const candidateIds = new Set(candidates.map((candidate) => candidate.id));
  const conditionByParticipantId = new Map(
    conditions.map((condition) => [condition.participantId, condition])
  );

  return {
    requestId,
    policyVersion,
    scoringProfile,
    roomId: room.id,
    participants: participants.map((participant) => ({
      participantId: participant.id,
      condition: (() => {
        const condition = conditionByParticipantId.get(participant.id);
        if (!condition) {
          return null;
        }
        return {
          availabilityWindows: condition.availabilityWindows.map((window) => ({
            ...window,
          })),
          maxBudgetKrw: condition.maxBudgetKrw,
          preferences: {
            requiredTags: [...condition.preferences.requiredTags],
            preferredTags: [...condition.preferences.preferredTags],
            avoidTags: [...condition.preferences.avoidTags],
          },
        };
      })(),
      responses: responses
        .filter((response) =>
          isCandidateResponseForSnapshot(response, participant.id, candidateIds)
        )
        .map((response) => ({
          candidateId: response.candidateId,
          availabilityStatus: response.availabilityStatus,
          travelBurden: response.travelBurden,
          note: response.note,
        })),
    })),
    candidates: candidates.map((candidate) => ({
      candidateId: candidate.id,
      displayOrder: candidate.displayOrder,
      time: candidate.time,
      place: candidate.place,
      estimatedCostPerPersonKrw: candidate.estimatedCostPerPersonKrw,
      tags: [...candidate.tags],
    })),
  };
}

function createInitialCoverage(snapshot: SolverSnapshot): ScoreResultCoverage {
  const submittedResponses = snapshot.participants.reduce(
    (count, participant) => count + participant.responses.length,
    0
  );

  return {
    respondedParticipants: snapshot.participants.filter(
      (participant) => participant.responses.length > 0
    ).length,
    totalParticipants: snapshot.participants.length,
    submittedResponses,
    expectedResponses:
      snapshot.participants.length * snapshot.candidates.length,
  };
}

export function createPendingScoreResult(
  snapshot: SolverSnapshot,
  clientRequestId: string
): ScoreResultRecord {
  return {
    id: randomUUID(),
    roomId: snapshot.roomId,
    clientRequestId,
    status: ScoreResultStatus.REQUESTED,
    policyVersion: snapshot.policyVersion,
    scoringProfile: snapshot.scoringProfile,
    inputSnapshotHash: createSnapshotHash(snapshot),
    participantCount: snapshot.participants.length,
    candidateCount: snapshot.candidates.length,
    coverage: createInitialCoverage(snapshot),
    recommendationStatus: null,
    recommendationWarnings: [],
    ranking: [],
    candidates: [],
    metadata: createScoringMetadata(snapshot.scoringProfile),
    error: null,
    createdAt: new Date(),
    completedAt: null,
  };
}

function createSnapshotHash(snapshot: SolverSnapshot): string {
  return `sha256:${createHash('sha256')
    .update(JSON.stringify(snapshot))
    .digest('hex')}`;
}
