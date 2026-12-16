import {
  INestApplication,
  Module,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { Participant } from '../src/rooms/infrastructure/persistence/typeorm/entities/participant.entity';
import { Candidate } from '../src/scheduling/infrastructure/persistence/typeorm/entities/candidate.entity';
import { Decision } from '../src/scheduling/infrastructure/persistence/typeorm/entities/decision.entity';
import { ParticipantResponse } from '../src/scheduling/infrastructure/persistence/typeorm/entities/participant-response.entity';
import { ParticipantCondition } from '../src/scheduling/infrastructure/persistence/typeorm/entities/participant-condition.entity';
import { Room } from '../src/rooms/infrastructure/persistence/typeorm/entities/room.entity';
import { ScoreResult } from '../src/scheduling/infrastructure/persistence/typeorm/entities/score-result.entity';
import { CalculationJob } from '../src/scheduling/infrastructure/persistence/typeorm/entities/calculation-job.entity';
import { RoomsModule } from '../src/rooms/rooms.module';
import { CalculationJobRunner } from '../src/scheduling/application/calculation-job.runner';
import { CALCULATION_QUEUE } from '../src/scheduling/application/ports/calculation-queue.port';
import { requireApiProxy } from '../src/common/api-proxy';
import { TypeOrmSchedulingPersistenceAdapter } from '../src/scheduling/infrastructure/persistence/typeorm/typeorm-scheduling-persistence.adapter';
import {
  SOLVER,
  type SolverPort,
} from '../src/scheduling/application/ports/solver.port';
import {
  SolverCallError,
  type SolverResponsePayload,
} from '../src/scheduling/application/ports/solver-contract';

const runCalculationE2e = process.env.RUN_CALCULATION_E2E === 'true';

const databaseUrl =
  process.env.DATABASE_URL ??
  'postgresql://meetpoint:meetpoint-local@localhost:5432/meetpoint';

@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'postgres',
      url: databaseUrl,
      entities: [
        Room,
        Participant,
        Candidate,
        Decision,
        ParticipantResponse,
        ScoreResult,
        CalculationJob,
        ParticipantCondition,
      ],
      synchronize: false,
      migrationsRun: false,
    }),
    RoomsModule,
  ],
})
class CalculationIntegrationModule {}

function candidatePayload(displayOrder: number) {
  return {
    displayOrder,
    time: {
      startsAt: `2026-09-01T${displayOrder === 1 ? '10:00:00' : '14:00:00'}.000Z`,
      endsAt: `2026-09-01T${displayOrder === 1 ? '12:00:00' : '16:00:00'}.000Z`,
      timezone: 'Asia/Seoul',
    },
    place: {
      name: `MeetPoint place ${displayOrder}`,
      address: 'Seoul Jung-gu 1',
      area: 'Jung-gu',
    },
    estimatedCostPerPersonKrw: 15000,
    tags: ['QUIET'],
  };
}

function wait(milliseconds: number) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

const describeCalculation = runCalculationE2e ? describe : describe.skip;

describeCalculation(
  'Queued calculation preview with PostgreSQL and Rust',
  () => {
    it('rolls back failed publishing, then processes and deduplicates the accepted job', async () => {
      const previousVercel = process.env.VERCEL;
      process.env.VERCEL = '1';
      const secret = 'a'.repeat(64);
      const publish = jest.fn<Promise<void>, [string]>();
      publish.mockRejectedValueOnce(
        new ServiceUnavailableException('CALCULATION_QUEUE_UNAVAILABLE')
      );
      publish.mockResolvedValue(undefined);
      let app: INestApplication<App> | undefined;
      let roomId: string | undefined;
      try {
        const moduleFixture = await Test.createTestingModule({
          imports: [CalculationIntegrationModule],
        })
          .overrideProvider(CALCULATION_QUEUE)
          .useValue({ publish })
          .compile();
        app = moduleFixture.createNestApplication();
        app.useLogger(false);
        app.use(requireApiProxy(secret));
        await app.init();
        const http = request(app.getHttpServer());
        const created = await http
          .post('/api/v1/rooms')
          .set('x-meetpoint-proxy-secret', secret)
          .send({
            title: 'Queue preview fixture',
            timezone: 'Asia/Seoul',
            host: { displayName: 'Host' },
          })
          .expect(201);
        roomId = created.body.room.id as string;
        for (const displayName of ['Member one', 'Member two']) {
          await http
            .post(`/api/v1/rooms/${created.body.room.roomCode}/participants`)
            .set('x-meetpoint-proxy-secret', secret)
            .send({ displayName })
            .expect(201);
        }
        const authorization = `Bearer ${created.body.access.hostToken}`;
        for (const order of [1, 2]) {
          await http
            .post(`/api/v1/rooms/${roomId}/candidates`)
            .set('x-meetpoint-proxy-secret', secret)
            .set('Authorization', authorization)
            .send(candidatePayload(order))
            .expect(201);
        }
        const start = () =>
          http
            .post(`/api/v1/rooms/${roomId}/calculations`)
            .set('x-meetpoint-proxy-secret', secret)
            .set('Authorization', authorization)
            .send({ clientRequestId: 'queue-preview' });
        await start()
          .expect(503)
          .expect(({ body }) => {
            expect(body.error.code).toBe('CALCULATION_QUEUE_UNAVAILABLE');
          });
        const db = app.get(DataSource);
        expect(await db.getRepository(CalculationJob).countBy({ roomId })).toBe(
          0
        );
        expect(await db.getRepository(ScoreResult).countBy({ roomId })).toBe(0);
        expect(
          (await db.getRepository(Room).findOneByOrFail({ id: roomId })).status
        ).toBe('OPEN');

        const started = await start().expect(202);
        const jobId = publish.mock.calls[1][0];
        expect(
          await db.getRepository(CalculationJob).findOneByOrFail({ id: jobId })
        ).toMatchObject({ status: 'REQUESTED', attemptCount: 0 });
        const workerPath = `/internal/calculation-jobs/${jobId}`;
        await http.post(workerPath).expect(403);
        for (let delivery = 0; delivery < 2; delivery++) {
          await http
            .post(workerPath)
            .set('x-meetpoint-proxy-secret', secret)
            .expect(200, { state: 'finished' });
        }
        expect(
          await db.getRepository(CalculationJob).findOneByOrFail({ id: jobId })
        ).toMatchObject({ status: 'COMPLETED', attemptCount: 1 });
        await http
          .get(`/api/v1/rooms/${roomId}/score-results/latest`)
          .set('x-meetpoint-proxy-secret', secret)
          .set('Authorization', authorization)
          .expect(200)
          .expect(({ body }) => {
            expect(body.scoreResult).toMatchObject({
              id: started.body.calculation.id,
              status: 'COMPLETED',
            });
          });
      } finally {
        try {
          if (roomId && app)
            await app
              .get(DataSource)
              .getRepository(Room)
              .delete({ id: roomId });
        } finally {
          if (previousVercel === undefined) delete process.env.VERCEL;
          else process.env.VERCEL = previousVercel;
          await app?.close();
        }
      }
    });
  }
);

describeCalculation(
  'Room calculation PostgreSQL + NestJS + Rust HTTP e2e',
  () => {
    let app: INestApplication<App>;
    let dataSource: DataSource;
    let roomId: string | undefined;

    beforeAll(async () => {
      const moduleFixture: TestingModule = await Test.createTestingModule({
        imports: [CalculationIntegrationModule],
      }).compile();

      app = moduleFixture.createNestApplication();
      app.useLogger(false);
      await app.init();
      dataSource = app.get(DataSource);
    });

    afterEach(async () => {
      if (roomId) {
        await dataSource.getRepository(Room).delete({ id: roomId });
        roomId = undefined;
      }
    });

    afterAll(async () => {
      await app.close();
    });

    async function pendingJob() {
      app.get(CalculationJobRunner).onModuleDestroy();
      const created = await request(app.getHttpServer())
        .post('/api/v1/rooms')
        .send({
          title: 'Worker persistence fault fixture',
          timezone: 'Asia/Seoul',
          host: { displayName: 'Worker host' },
        })
        .expect(201);
      roomId = created.body.room.id as string;
      for (const displayName of ['Worker member one', 'Worker member two']) {
        await request(app.getHttpServer())
          .post(`/api/v1/rooms/${created.body.room.roomCode}/participants`)
          .send({ displayName })
          .expect(201);
      }
      for (const order of [1, 2]) {
        await request(app.getHttpServer())
          .post(`/api/v1/rooms/${roomId}/candidates`)
          .set('Authorization', `Bearer ${created.body.access.hostToken}`)
          .send(candidatePayload(order))
          .expect(201);
      }
      const started = await request(app.getHttpServer())
        .post(`/api/v1/rooms/${roomId}/calculations`)
        .set('Authorization', `Bearer ${created.body.access.hostToken}`)
        .send({ clientRequestId: 'worker-fault-request' })
        .expect(202);
      return dataSource.getRepository(CalculationJob).findOneByOrFail({
        scoreResultId: started.body.calculation.id as string,
      });
    }

    async function injectFault(
      table: 'calculation_jobs' | 'rooms' | 'score_results',
      status: string
    ) {
      if (
        !/^meetpoint_(?:recovery|browser)_test_[a-f0-9]{16}$/.test(
          new URL(databaseUrl).pathname.slice(1)
        )
      ) {
        throw new Error(
          'Fault injection requires the isolated test DB runner.'
        );
      }
      await dataSource.query(`CREATE FUNCTION worker_test_fault() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN IF NEW."${table === 'rooms' ? 'id' : 'roomId'}"::text = '${roomId}' AND NEW.status = '${status}' THEN
          RAISE EXCEPTION USING ERRCODE = '08006', MESSAGE = 'Injected test transaction failure';
        END IF; RETURN NEW; END $$`);
      await dataSource.query(
        `CREATE TRIGGER worker_test_fault AFTER UPDATE ON ${table} FOR EACH ROW EXECUTE FUNCTION worker_test_fault()`
      );
    }

    async function clearFault(table: string) {
      await dataSource.query(
        `DROP TRIGGER IF EXISTS worker_test_fault ON ${table}`
      );
      await dataSource.query('DROP FUNCTION IF EXISTS worker_test_fault()');
    }

    async function workerState(job: CalculationJob) {
      return {
        job: await dataSource
          .getRepository(CalculationJob)
          .findOneByOrFail({ id: job.id }),
        score: await dataSource
          .getRepository(ScoreResult)
          .findOneByOrFail({ id: job.scoreResultId }),
        room: await dataSource
          .getRepository(Room)
          .findOneByOrFail({ id: job.roomId }),
      };
    }

    async function expireLease(job: CalculationJob) {
      await dataSource
        .getRepository(CalculationJob)
        .update(job.id, { lockedAt: new Date(Date.now() - 60_000) });
    }

    it('runs the HOST calculation flow and rejects MEMBER and invalid state requests', async () => {
      const created = await request(app.getHttpServer())
        .post('/api/v1/rooms')
        .send({
          title: 'Calculation integration room',
          timezone: 'Asia/Seoul',
          host: { displayName: 'Calculation host' },
        })
        .expect(201);
      roomId = created.body.room.id;

      await request(app.getHttpServer())
        .post(`/api/v1/rooms/${roomId}/calculations`)
        .set('Authorization', `Bearer ${created.body.access.hostToken}`)
        .send({ clientRequestId: 'invalid-draft-calculation' })
        .expect(409)
        .expect(({ body }) => {
          expect(body.error).toMatchObject({
            code: 'ROOM_STATE_CONFLICT',
            details: {},
            requestId: expect.stringMatching(/^req_/),
          });
        });

      const members = [] as Array<{
        token: string;
        id: string;
        recoveryCode: string;
      }>;
      for (const displayName of ['Member one', 'Member two']) {
        const joined = await request(app.getHttpServer())
          .post(`/api/v1/rooms/${created.body.room.roomCode}/participants`)
          .send({ displayName })
          .expect(201);
        members.push({
          token: joined.body.access.participantToken,
          id: joined.body.participant.id,
          recoveryCode: joined.body.recovery.code,
        });
      }

      const candidates = [] as string[];
      for (const displayOrder of [1, 2]) {
        const candidate = await request(app.getHttpServer())
          .post(`/api/v1/rooms/${roomId}/candidates`)
          .set('Authorization', `Bearer ${created.body.access.hostToken}`)
          .send(candidatePayload(displayOrder))
          .expect(201);
        candidates.push(candidate.body.candidate.id);
      }

      const participants = [
        {
          id: created.body.hostParticipant.id,
          token: created.body.access.hostToken,
        },
        ...members,
      ];
      for (const participant of participants) {
        await request(app.getHttpServer())
          .put(
            `/api/v1/rooms/${roomId}/participants/${participant.id}/conditions`
          )
          .set('Authorization', `Bearer ${participant.token}`)
          .send({
            availabilityWindows: [
              {
                startsAt: '2026-09-01T09:00:00.000Z',
                endsAt: '2026-09-01T18:00:00.000Z',
              },
            ],
            maxBudgetKrw: null,
            preferences: {
              requiredTags: [],
              preferredTags: [],
              avoidTags: [],
            },
          })
          .expect(200);
      }
      for (const participant of participants) {
        for (const candidateId of candidates) {
          await request(app.getHttpServer())
            .put(
              `/api/v1/rooms/${roomId}/participants/${participant.id}/responses/${candidateId}`
            )
            .set('Authorization', `Bearer ${participant.token}`)
            .send({
              candidateVersion: 1,
              availabilityStatus: 'AVAILABLE',
              travelBurden: 'EASY',
            })
            .expect(200);
        }
      }

      await request(app.getHttpServer())
        .post(`/api/v1/rooms/${roomId}/calculations`)
        .set('Authorization', `Bearer ${members[0].token}`)
        .send({ clientRequestId: 'member-calculation' })
        .expect(403)
        .expect(({ body }) => {
          expect(body.error).toMatchObject({
            code: 'HOST_ONLY',
            details: {},
            requestId: expect.stringMatching(/^req_/),
          });
        });

      const started = await request(app.getHttpServer())
        .post(`/api/v1/rooms/${roomId}/calculations`)
        .set('Authorization', `Bearer ${created.body.access.hostToken}`)
        .send({ clientRequestId: 'host-calculation' })
        .expect(202);
      expect(started.body.calculation).toMatchObject({
        roomId,
        status: 'REQUESTED',
        policyVersion: 'condition-aware-1',
        scoringProfile: 'CONDITION_AWARE',
      });

      let completed;
      for (let attempt = 0; attempt < 20; attempt += 1) {
        completed = await request(app.getHttpServer())
          .get(
            `/api/v1/rooms/${roomId}/calculations/${started.body.calculation.id}`
          )
          .set('Authorization', `Bearer ${members[0].token}`)
          .expect(200);
        if (
          !['REQUESTED', 'RUNNING'].includes(completed.body.calculation.status)
        ) {
          break;
        }
        await wait(100);
      }

      if (!completed) throw new Error('Missing calculation response');
      expect(completed.body.calculation).toMatchObject({
        status: 'COMPLETED',
        scoringProfile: 'CONDITION_AWARE',
        metadata: {
          scoringProfile: 'CONDITION_AWARE',
        },
      });
      expect(completed.body.calculation.candidates).toHaveLength(2);

      const room = await request(app.getHttpServer())
        .get(`/api/v1/rooms/${roomId}`)
        .set('Authorization', `Bearer ${created.body.access.hostToken}`)
        .expect(200);
      expect(room.body.room.status).toBe('CALCULATED');

      const latest = await request(app.getHttpServer())
        .get(`/api/v1/rooms/${roomId}/score-results/latest`)
        .set('Authorization', `Bearer ${members[0].token}`)
        .expect(200);
      expect(latest.body.scoreResult).toMatchObject({
        id: started.body.calculation.id,
        status: 'COMPLETED',
        scoringProfile: 'CONDITION_AWARE',
      });

      const calculatedRoom = await dataSource
        .getRepository(Room)
        .findOneByOrFail({ id: roomId! });
      const calculatedScore = await dataSource
        .getRepository(ScoreResult)
        .findOneByOrFail({ id: started.body.calculation.id });
      await dataSource
        .getRepository(Participant)
        .update(created.body.hostParticipant.id, {
          tokenExpiresAt: new Date(Date.now() - 1),
        });
      const recoveredHost = await request(app.getHttpServer())
        .post(`/api/v1/rooms/${roomId}/recovery`)
        .send({ recoveryCode: created.body.recovery.code })
        .expect(201);
      expect(recoveredHost.body.participant).toMatchObject({
        id: created.body.hostParticipant.id,
        role: 'HOST',
      });
      await request(app.getHttpServer())
        .get(`/api/v1/rooms/${roomId}`)
        .set('Authorization', `Bearer ${created.body.access.hostToken}`)
        .expect(401);
      created.body.access.hostToken =
        recoveredHost.body.access.participantToken;
      expect(
        await dataSource.getRepository(Room).findOneByOrFail({ id: roomId! })
      ).toEqual(calculatedRoom);
      expect(
        await dataSource
          .getRepository(ScoreResult)
          .findOneByOrFail({ id: started.body.calculation.id })
      ).toEqual(calculatedScore);
      expect(
        await dataSource.getRepository(Participant).countBy({ roomId })
      ).toBe(3);

      const selectedCandidateId =
        completed.body.calculation.candidates[0].candidateId;
      const confirmed = await request(app.getHttpServer())
        .post(`/api/v1/rooms/${roomId}/decision`)
        .set('Authorization', `Bearer ${created.body.access.hostToken}`)
        .send({
          candidateId: selectedCandidateId,
          scoreResultId: started.body.calculation.id,
          acknowledgeIssues: false,
        })
        .expect(201);
      expect(confirmed.body).toMatchObject({
        decision: {
          candidateId: selectedCandidateId,
          scoreResultId: started.body.calculation.id,
          status: 'CONFIRMED',
        },
        roomStatus: 'CONFIRMED',
      });

      const confirmedRoom = await dataSource
        .getRepository(Room)
        .findOneByOrFail({ id: roomId! });
      const confirmedDecision = await dataSource
        .getRepository(Decision)
        .findOneByOrFail({ id: confirmed.body.decision.id });
      const responsesBeforeRecovery = await dataSource
        .getRepository(ParticipantResponse)
        .find({ where: { roomId }, order: { id: 'ASC' } });
      const conditionsBeforeRecovery = await dataSource
        .getRepository(ParticipantCondition)
        .find({ where: { roomId }, order: { participantId: 'ASC' } });
      await dataSource
        .getRepository(Participant)
        .update(members[0].id, { tokenExpiresAt: new Date(Date.now() - 1) });
      const recoveredMember = await request(app.getHttpServer())
        .post(`/api/v1/rooms/${roomId}/recovery`)
        .send({ recoveryCode: members[0].recoveryCode })
        .expect(201);
      expect(recoveredMember.body.participant).toMatchObject({
        id: members[0].id,
        role: 'MEMBER',
      });
      members[0].token = recoveredMember.body.access.participantToken;
      expect(
        await dataSource.getRepository(Room).findOneByOrFail({ id: roomId! })
      ).toEqual(confirmedRoom);
      expect(
        await dataSource
          .getRepository(Decision)
          .findOneByOrFail({ id: confirmed.body.decision.id })
      ).toEqual(confirmedDecision);
      expect(
        await dataSource
          .getRepository(ParticipantResponse)
          .find({ where: { roomId }, order: { id: 'ASC' } })
      ).toEqual(responsesBeforeRecovery);
      expect(
        await dataSource
          .getRepository(ParticipantCondition)
          .find({ where: { roomId }, order: { participantId: 'ASC' } })
      ).toEqual(conditionsBeforeRecovery);

      const decision = await request(app.getHttpServer())
        .get(`/api/v1/rooms/${roomId}/decision`)
        .set('Authorization', `Bearer ${members[0].token}`)
        .expect(200);
      expect(decision.body.decision).toMatchObject({
        id: confirmed.body.decision.id,
        status: 'CONFIRMED',
        candidate: { id: selectedCandidateId },
      });

      const reopened = await request(app.getHttpServer())
        .post(`/api/v1/rooms/${roomId}/decision/reopen`)
        .set('Authorization', `Bearer ${created.body.access.hostToken}`)
        .send({ reason: '통합 테스트에서 재검토' })
        .expect(200);
      expect(reopened.body).toMatchObject({
        decision: { id: confirmed.body.decision.id, status: 'REOPENED' },
        roomStatus: 'OPEN',
        nextStep: 'CANDIDATE_OR_RESPONSE_CHANGE_THEN_RECALCULATE',
      });
    });
    it.each(['claim', 'complete', 'retry', 'failed'] as const)(
      'rolls back a PostgreSQL %s fault and recovers the job with the actual Solver',
      async (phase) => {
        const job = await pendingJob();
        const solver = app.get<SolverPort>(SOLVER);
        let first = true;
        const worker = new CalculationJobRunner(
          new TypeOrmSchedulingPersistenceAdapter(dataSource),
          {
            solve: (snapshot) => {
              if (first && ['retry', 'failed'].includes(phase)) {
                first = false;
                throw new SolverCallError(
                  'SOLVER_UNAVAILABLE',
                  'Injected Solver failure',
                  phase === 'retry'
                );
              }
              return solver.solve(snapshot);
            },
          }
        );
        const table =
          phase === 'claim'
            ? 'calculation_jobs'
            : phase === 'retry'
              ? 'score_results'
              : 'rooms';
        const status =
          phase === 'claim'
            ? 'RUNNING'
            : phase === 'retry'
              ? 'REQUESTED'
              : phase === 'failed'
                ? 'OPEN'
                : 'CALCULATED';
        const before = await workerState(job);
        try {
          await injectFault(table, status);
          expect(await worker.runOne()).toBe(false);
          const rolledBack = await workerState(job);
          if (phase === 'claim') expect(rolledBack).toEqual(before);
          else {
            expect(rolledBack.job).toMatchObject({
              status: 'RUNNING',
              attemptCount: 1,
              lastError: null,
              completedAt: null,
            });
            expect(rolledBack.score).toMatchObject({
              status: 'RUNNING',
              error: null,
              completedAt: null,
              candidates: [],
            });
            expect(rolledBack.room).toEqual(before.room);
            expect(await worker.runOne()).toBe(false);
          }
        } finally {
          await clearFault(table);
        }
        if (phase !== 'claim') await expireLease(job);
        expect(await worker.runOne()).toBe(true);
        const completed = await workerState(job);
        expect(completed.job.status).toBe('COMPLETED');
        expect(completed.score).toMatchObject({
          status: 'COMPLETED',
          error: null,
        });
        expect(completed.score.candidates).toHaveLength(2);
        expect(completed.room.status).toBe('CALCULATED');
        expect(await worker.runOne()).toBe(false);
        expect(await workerState(job)).toEqual(completed);
      }
    );

    it('fences an old PostgreSQL claim after another worker completes the same snapshot', async () => {
      const job = await pendingJob();
      const solver = app.get<SolverPort>(SOLVER);
      let release!: () => void;
      let solving!: () => void;
      const started = new Promise<void>((resolve) => {
        solving = resolve;
      });
      const blocked = new Promise<void>((resolve) => {
        release = resolve;
      });
      const oldWorker = new CalculationJobRunner(
        new TypeOrmSchedulingPersistenceAdapter(dataSource),
        {
          solve: async (snapshot): Promise<SolverResponsePayload> => {
            const response = await solver.solve(snapshot);
            solving();
            await blocked;
            return { ...response, recommendationWarnings: ['OLD_CLAIM'] };
          },
        }
      );
      const pending = oldWorker.runOne();
      try {
        await started;
        await expireLease(job);
        const replacement = new CalculationJobRunner(
          new TypeOrmSchedulingPersistenceAdapter(dataSource),
          solver
        );
        expect(await replacement.runOne()).toBe(true);
        const completed = await workerState(job);
        release();
        await pending;
        expect(await workerState(job)).toEqual(completed);
        expect(completed.job.attemptCount).toBe(2);
      } finally {
        release();
        await pending;
      }
    });
  }
);
