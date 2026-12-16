import { getLatestScoreResult } from "@/entities/calculation";
import type { CalculationPayload } from "@/entities/calculation";
import { getDecision } from "@/entities/decision";
import type { DecisionPayload } from "@/entities/decision";
import type { RoomDetailsResponse } from "@/entities/room";

export type RoomSessionData = {
  latestScoreResult: CalculationPayload | null;
  decision: DecisionPayload | null;
};

export type RoomSessionSnapshot = {
  room: RoomDetailsResponse;
  token: string;
  data: RoomSessionData;
};

export function loadRoomSessionData(
  response: RoomDetailsResponse,
  token: string,
  previous: RoomSessionSnapshot | null,
) {
  const { room, currentParticipant } = response;
  const sameSession = previous?.room.room.id === room.id &&
    previous.room.currentParticipant.id === currentParticipant.id && previous.token === token;
  const sameRevision = sameSession && previous.room.room.status === room.status &&
    previous.room.room.updatedAt === room.updatedAt;
  const previousScore = sameSession ? previous.data.latestScoreResult : null;
  const matchingScore = previousScore && previousScore.id === room.latestScoreResultId ? previousScore : null;
  const previousDecision = sameRevision ? previous.data.decision : null;

  // A reopened room can keep a COMPLETED result and later mark it STALE
  // without changing the room row. Keep checking scores in OPEN rooms.
  const latestScoreResult = matchingScore && (
    matchingScore.status === "STALE" || (
      matchingScore.status === "COMPLETED" &&
      (room.status === "CALCULATED" || room.status === "CONFIRMED")
    )
  ) ? matchingScore : null;
  // Keep the completed card mounted when only the room revision changes.
  const scoreNeedsRefresh = !latestScoreResult ||
    (latestScoreResult.status === "COMPLETED" && !sameRevision);
  const decision = previousDecision?.id === room.currentDecisionId ? previousDecision : null;

  const scoreRead = room.latestScoreResultId && scoreNeedsRefresh
    ? getLatestScoreResult(room.id, token).then(({ scoreResult }) =>
      scoreResult.roomId === room.id && scoreResult.id === room.latestScoreResultId ? scoreResult : null,
    ).catch(() => null)
    : Promise.resolve(latestScoreResult);
  const decisionRead = room.currentDecisionId && !decision
    ? getDecision(room.id, token).then(({ decision }) =>
      decision.roomId === room.id && decision.id === room.currentDecisionId ? decision : null,
    ).catch(() => null)
    : Promise.resolve(decision);

  return { latestScoreResult, decision, scoreRead, decisionRead };
}
