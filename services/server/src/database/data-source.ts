import 'reflect-metadata';
import { ReconfirmEditedCandidateResponses20261012000000 } from './migrations/20261012000000-reconfirm-edited-candidate-responses';
import { AddParticipantRecovery20261001000000 } from './migrations/20261001000000-add-participant-recovery';
import { DataSource } from 'typeorm';
import { Participant } from '../rooms/infrastructure/persistence/typeorm/entities/participant.entity';
import { Candidate } from '../scheduling/infrastructure/persistence/typeorm/entities/candidate.entity';
import { Decision } from '../scheduling/infrastructure/persistence/typeorm/entities/decision.entity';
import { ParticipantResponse } from '../scheduling/infrastructure/persistence/typeorm/entities/participant-response.entity';
import { ParticipantCondition } from '../scheduling/infrastructure/persistence/typeorm/entities/participant-condition.entity';
import { Room } from '../rooms/infrastructure/persistence/typeorm/entities/room.entity';
import { ScoreResult } from '../scheduling/infrastructure/persistence/typeorm/entities/score-result.entity';
import { CalculationJob } from '../scheduling/infrastructure/persistence/typeorm/entities/calculation-job.entity';
import { CreateRoomsAndParticipants20260814000000 } from './migrations/20260814000000-create-rooms-and-participants';
import { CreateCandidatesAndResponses20260815000000 } from './migrations/20260815000000-create-candidates-and-responses';
import { CreateScoreResults20260816000000 } from './migrations/20260816000000-create-score-results';
import { CreateDecisions20260817000000 } from './migrations/20260817000000-create-decisions';
import { CreateParticipantConditions20260818000000 } from './migrations/20260818000000-create-participant-conditions';
import { CreateCalculationJobs20260921000000 } from './migrations/20260921000000-create-calculation-jobs';

export const databaseUrl =
  process.env.DATABASE_URL ??
  'postgresql://meetpoint:meetpoint-local@localhost:5432/meetpoint';

if (process.env.NODE_ENV === 'production') {
  let valid = false;
  try {
    const url = new URL(process.env.DATABASE_URL ?? '');
    valid =
      ['postgres:', 'postgresql:'].includes(url.protocol) &&
      Boolean(
        url.hostname && url.username && url.password && url.pathname.length > 1
      );
  } catch {
    /* Report only the variable name, never credentials. */
  }
  if (!valid) throw new Error('Invalid environment variable: DATABASE_URL');
}

const dataSource = new DataSource({
  type: 'postgres',
  url: databaseUrl,
  entities: [
    Room,
    Participant,
    Candidate,
    ParticipantResponse,
    ScoreResult,
    CalculationJob,
    Decision,
    ParticipantCondition,
  ],
  migrations: [
    AddParticipantRecovery20261001000000,
    CreateRoomsAndParticipants20260814000000,
    CreateCandidatesAndResponses20260815000000,
    CreateScoreResults20260816000000,
    CreateDecisions20260817000000,
    CreateParticipantConditions20260818000000,
    CreateCalculationJobs20260921000000,
    ReconfirmEditedCandidateResponses20261012000000,
  ],
  synchronize: false,
  migrationsRun: false,
});

export default dataSource;
