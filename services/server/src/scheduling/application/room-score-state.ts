import { ScoreResultStatus } from '../domain/calculation/score-result';
import {
  RoomStatus,
  type RoomRecord,
} from '../../rooms/domain/room/room-status';
import type { SchedulingRepositories } from './ports/scheduling-persistence.port';

export async function markLatestScoreResultStale(
  repositories: SchedulingRepositories,
  room: RoomRecord
): Promise<void> {
  if (!room.latestScoreResultId) {
    return;
  }

  const scoreResult = await repositories.scoreResults.findById(
    room.latestScoreResultId
  );
  if (scoreResult && scoreResult.status === ScoreResultStatus.COMPLETED) {
    scoreResult.status = ScoreResultStatus.STALE;
    await repositories.scoreResults.save(scoreResult);
  }
}

export async function invalidateScheduleAfterParticipantRemoval(
  repositories: SchedulingRepositories,
  room: RoomRecord
): Promise<RoomRecord> {
  await markLatestScoreResultStale(repositories, room);
  if (room.status !== RoomStatus.CALCULATED) return room;
  return repositories.rooms.save({
    ...room,
    status: RoomStatus.OPEN,
    updatedAt: new Date(),
  });
}
