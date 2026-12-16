import type { CandidateRecord } from '../../domain/candidate/candidate';
import type { DecisionRecord } from '../../domain/decision/decision';
import type { ParticipantConditionRecord } from '../../domain/participant-condition/participant-condition';
import type { ParticipantResponseRecord } from '../../domain/participant-response/participant-response';
import type { ScoreResultRecord } from '../../domain/calculation/score-result';
import type {
  CalculationJobRecord,
  CalculationJobStatus,
} from '../../domain/calculation/calculation-job';
import type {
  RepositoryLookupOptions,
  RoomsRepositories,
} from '../../../rooms/application/ports/rooms-persistence.port';

export interface CandidateRepositoryPort {
  findById(id: string): Promise<CandidateRecord | null>;
  findByRoomId(
    roomId: string,
    options?: { activeOnly?: boolean; ordered?: boolean }
  ): Promise<CandidateRecord[]>;
  save(candidate: CandidateRecord): Promise<CandidateRecord>;
  saveIfVersion(
    candidate: CandidateRecord,
    expectedVersion: number
  ): Promise<CandidateRecord | null>;
}

export interface ParticipantResponseRepositoryPort {
  findByRoomId(roomId: string): Promise<ParticipantResponseRecord[]>;
  findByParticipantAndCandidate(
    roomId: string,
    participantId: string,
    candidateId: string
  ): Promise<ParticipantResponseRecord | null>;
  save(response: ParticipantResponseRecord): Promise<ParticipantResponseRecord>;
}

export interface ParticipantConditionRepositoryPort {
  findByParticipantId(
    roomId: string,
    participantId: string
  ): Promise<ParticipantConditionRecord | null>;
  findByRoomId(roomId: string): Promise<ParticipantConditionRecord[]>;
  save(
    condition: ParticipantConditionRecord
  ): Promise<ParticipantConditionRecord>;
}

export interface ScoreResultRepositoryPort {
  findById(
    id: string,
    options?: RepositoryLookupOptions
  ): Promise<ScoreResultRecord | null>;
  findByRoomAndClientRequestId(
    roomId: string,
    clientRequestId: string
  ): Promise<ScoreResultRecord | null>;
  findLatestByRoomId(roomId: string): Promise<ScoreResultRecord | null>;
  save(scoreResult: ScoreResultRecord): Promise<ScoreResultRecord>;
}

export interface CalculationJobRepositoryPort {
  findById(
    id: string,
    options?: RepositoryLookupOptions
  ): Promise<CalculationJobRecord | null>;
  save(job: CalculationJobRecord): Promise<CalculationJobRecord>;
  claimNextRunnable(
    now: Date,
    leaseExpiredBefore: Date,
    jobId?: string
  ): Promise<CalculationJobRecord | null>;
  countByStatus(status: CalculationJobStatus): Promise<number>;
}

export interface DecisionRepositoryPort {
  findById(id: string, roomId: string): Promise<DecisionRecord | null>;
  findConfirmedByRoomId(roomId: string): Promise<DecisionRecord | null>;
  save(decision: DecisionRecord): Promise<DecisionRecord>;
}

export interface SchedulingRepositories extends RoomsRepositories {
  candidates: CandidateRepositoryPort;
  responses: ParticipantResponseRepositoryPort;
  conditions: ParticipantConditionRepositoryPort;
  scoreResults: ScoreResultRepositoryPort;
  calculationJobs: CalculationJobRepositoryPort;
  decisions: DecisionRepositoryPort;
}

export interface SchedulingPersistencePort {
  transaction<T>(
    work: (repositories: SchedulingRepositories) => Promise<T>
  ): Promise<T>;
}

export const SCHEDULING_PERSISTENCE = Symbol('SCHEDULING_PERSISTENCE');
