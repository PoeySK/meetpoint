import type { CandidateRecord } from '../../../scheduling/domain/candidate/candidate';
import type { ParticipantResponseRecord } from '../../../scheduling/domain/participant-response/participant-response';
import type { ParticipantConditionRecord } from '../../../scheduling/domain/participant-condition/participant-condition';
import type { RoomRecord } from '../../domain/room/room-status';
import type { RoomsRepositories } from './rooms-persistence.port';

export interface RoomSchedule {
  candidates: CandidateRecord[];
  myResponses: ParticipantResponseRecord[];
  myCondition: ParticipantConditionRecord | null;
}

export interface RoomScheduleTransaction extends RoomsRepositories {
  getSchedule(roomId: string, participantId: string): Promise<RoomSchedule>;
  invalidateSchedule(room: RoomRecord): Promise<RoomRecord>;
}

export abstract class RoomSchedulePort {
  abstract transaction<T>(
    work: (transaction: RoomScheduleTransaction) => Promise<T>
  ): Promise<T>;
}
