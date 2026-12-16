import { RoomSchedulePort } from '../rooms/application/ports/room-schedule.port';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Candidate } from './infrastructure/persistence/typeorm/entities/candidate.entity';
import { Decision } from './infrastructure/persistence/typeorm/entities/decision.entity';
import { ParticipantResponse } from './infrastructure/persistence/typeorm/entities/participant-response.entity';
import { ParticipantCondition } from './infrastructure/persistence/typeorm/entities/participant-condition.entity';
import { ScoreResult } from './infrastructure/persistence/typeorm/entities/score-result.entity';
import { CalculationJob } from './infrastructure/persistence/typeorm/entities/calculation-job.entity';
import { CalculationJobRunner } from './application/calculation-job.runner';
import { CandidateController } from './presentation/http/controllers/candidate.controller';
import { CalculationController } from './presentation/http/controllers/calculation.controller';
import { CalculationQueueController } from './presentation/http/controllers/calculation-queue.controller';
import { CALCULATION_QUEUE } from './application/ports/calculation-queue.port';
import { calculationQueue } from './infrastructure/queue/calculation-queue';
import { DecisionController } from './presentation/http/controllers/decision.controller';
import { ParticipantResponseController } from './presentation/http/controllers/participant-response.controller';
import { ParticipantConditionController } from './presentation/http/controllers/participant-condition.controller';
import { CreateCandidateUseCase } from './application/commands/create-candidate.use-case';
import { UpdateCandidateUseCase } from './application/commands/update-candidate.use-case';
import { ArchiveCandidateUseCase } from './application/commands/archive-candidate.use-case';
import { UpsertParticipantResponseUseCase } from './application/commands/upsert-participant-response.use-case';
import { UpsertParticipantConditionUseCase } from './application/commands/upsert-participant-condition.use-case';
import { StartCalculationUseCase } from './application/commands/start-calculation.use-case';
import { ConfirmDecisionUseCase } from './application/commands/confirm-decision.use-case';
import { ReopenDecisionUseCase } from './application/commands/reopen-decision.use-case';
import { GetCalculationQuery } from './application/queries/get-calculation.query';
import { GetLatestScoreResultQuery } from './application/queries/get-latest-score-result.query';
import { GetDecisionQuery } from './application/queries/get-decision.query';
import { TypeOrmSchedulingPersistenceAdapter } from './infrastructure/persistence/typeorm/typeorm-scheduling-persistence.adapter';
import { SolverAdapter } from './infrastructure/solver/solver.adapter';
import { SolverHttpClient } from './infrastructure/solver/solver-http-client';
import { SCHEDULING_PERSISTENCE } from './application/ports/scheduling-persistence.port';
import { SOLVER } from './application/ports/solver.port';
import { RoomAccessModule } from '../rooms/room-access.module';
import { RoomScheduling } from './application/room-scheduling';

@Module({
  exports: [RoomSchedulePort],
  imports: [
    RoomAccessModule,
    TypeOrmModule.forFeature([
      Candidate,
      Decision,
      ParticipantResponse,
      ParticipantCondition,
      ScoreResult,
      CalculationJob,
    ]),
  ],
  controllers: [
    CandidateController,
    ParticipantResponseController,
    ParticipantConditionController,
    CalculationController,
    CalculationQueueController,
    DecisionController,
  ],
  providers: [
    { provide: RoomSchedulePort, useClass: RoomScheduling },
    CreateCandidateUseCase,
    UpdateCandidateUseCase,
    ArchiveCandidateUseCase,
    UpsertParticipantResponseUseCase,
    UpsertParticipantConditionUseCase,
    StartCalculationUseCase,
    CalculationJobRunner,
    { provide: CALCULATION_QUEUE, useValue: calculationQueue },
    ConfirmDecisionUseCase,
    ReopenDecisionUseCase,
    GetCalculationQuery,
    GetLatestScoreResultQuery,
    GetDecisionQuery,
    TypeOrmSchedulingPersistenceAdapter,
    {
      provide: SCHEDULING_PERSISTENCE,
      useExisting: TypeOrmSchedulingPersistenceAdapter,
    },
    SolverHttpClient,
    SolverAdapter,
    { provide: SOLVER, useExisting: SolverAdapter },
  ],
})
export class SchedulingModule {}
