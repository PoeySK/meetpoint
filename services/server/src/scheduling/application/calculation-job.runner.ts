import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import {
  CalculationJobStatus,
  type CalculationJobRecord,
} from '../domain/calculation/calculation-job';
import {
  ScoreResultStatus,
  type ScoreResultError,
} from '../domain/calculation/score-result';
import { saveCalculationOutcome } from './calculation-job-outcome';
import {
  SCHEDULING_PERSISTENCE,
  type SchedulingPersistencePort,
} from './ports/scheduling-persistence.port';
import { SOLVER, type SolverPort } from './ports/solver.port';
import {
  SolverCallError,
  type SolverResponsePayload,
} from './ports/solver-contract';

const DEFAULT_RETRY_DELAY_MS = 1_000;
const DEFAULT_LEASE_MS = 30_000;
const DEFAULT_POLL_INTERVAL_MS = 1_000;

@Injectable()
export class CalculationJobRunner
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private isDraining = false;
  private stopped = false;
  private readonly logger = new Logger(CalculationJobRunner.name);
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(
    @Inject(SCHEDULING_PERSISTENCE)
    private readonly persistence: SchedulingPersistencePort,
    @Inject(SOLVER) private readonly solver: SolverPort
  ) {}

  onApplicationBootstrap() {
    if (process.env.VERCEL === '1') return;
    this.trigger();
    this.timer = setInterval(
      () => this.trigger(),
      this.readPositiveIntegerEnv(
        'CALCULATION_JOB_POLL_INTERVAL_MS',
        DEFAULT_POLL_INTERVAL_MS
      )
    );
  }

  onModuleDestroy() {
    this.stopped = true;
    if (this.timer) {
      clearInterval(this.timer);
    }
  }

  trigger() {
    if (!this.stopped && !this.isDraining) {
      void this.drain().catch((error: unknown) => {
        this.logWorkerFailure('drain', error);
      });
    }
  }

  async processQueuedJob(jobId: string) {
    await this.runOne(jobId);
    return this.persistence.transaction(async ({ calculationJobs }) => {
      const job = await calculationJobs.findById(jobId);
      if (!job) return 'missing';
      return job.status === CalculationJobStatus.COMPLETED ||
        job.status === CalculationJobStatus.FAILED
        ? 'finished'
        : 'pending';
    });
  }

  async runOne(jobId?: string): Promise<boolean> {
    if (this.stopped) return false;
    let claimed: CalculationJobRecord | null;
    try {
      claimed = await this.claimNextJob(jobId);
    } catch (error) {
      this.logWorkerFailure('claim', error);
      return false;
    }
    if (!claimed) {
      return false;
    }

    if (jobId && claimed.attemptCount > claimed.maxAttempts) {
      return this.saveFailure(claimed, {
        code: 'CALCULATION_JOB_INTERRUPTED',
        message: 'Calculation retry limit reached after interrupted attempts.',
        retryable: false,
        details: {},
      });
    }

    let response: SolverResponsePayload;
    try {
      response = await this.solver.solve(claimed.snapshot);
    } catch (error) {
      return this.saveFailure(claimed, this.toSolverError(error));
    }
    try {
      await saveCalculationOutcome(this.persistence, claimed, { response });
    } catch (error) {
      this.logWorkerFailure('complete', error, claimed);
      return false;
    }
    return true;
  }

  private async saveFailure(
    job: CalculationJobRecord,
    error: ScoreResultError
  ) {
    try {
      await saveCalculationOutcome(this.persistence, job, {
        error,
        retryDelayMs: this.readPositiveIntegerEnv(
          'CALCULATION_JOB_RETRY_DELAY_MS',
          DEFAULT_RETRY_DELAY_MS
        ),
      });
      return true;
    } catch (storageError) {
      this.logWorkerFailure('failure', storageError, job);
      return false;
    }
  }

  private async drain() {
    this.isDraining = true;
    try {
      while (!this.stopped && (await this.runOne())) {
        // 작업 처리는 반복 조건의 runOne에서 수행한다.
      }
    } finally {
      this.isDraining = false;
    }
  }

  private async claimNextJob(
    jobId?: string
  ): Promise<CalculationJobRecord | null> {
    const now = new Date();
    const leaseExpiredBefore = new Date(
      now.getTime() -
        this.readPositiveIntegerEnv(
          'CALCULATION_JOB_LEASE_MS',
          DEFAULT_LEASE_MS
        )
    );
    return this.persistence.transaction(
      async ({ calculationJobs, scoreResults }) => {
        const job = await calculationJobs.claimNextRunnable(
          now,
          leaseExpiredBefore,
          jobId
        );
        if (!job) {
          return null;
        }
        const scoreResult = await scoreResults.findById(job.scoreResultId, {
          lock: true,
        });
        if (
          !scoreResult ||
          scoreResult.status === ScoreResultStatus.COMPLETED ||
          scoreResult.status === ScoreResultStatus.FAILED
        ) {
          await calculationJobs.save({
            ...job,
            status: CalculationJobStatus.FAILED,
            lastError: {
              code: 'CALCULATION_JOB_ORPHANED',
              message: 'Calculation job cannot be applied to its score result.',
              retryable: false,
              details: {},
            },
            completedAt: now,
            updatedAt: now,
          });
          return null;
        }
        await scoreResults.save({
          ...scoreResult,
          status: ScoreResultStatus.RUNNING,
          error: null,
        });
        return job;
      }
    );
  }

  private toSolverError(error: unknown): SolverCallError {
    return error instanceof SolverCallError
      ? error
      : new SolverCallError(
          'SOLVER_ERROR',
          'Solver returned an invalid response.',
          false,
          {}
        );
  }

  private logWorkerFailure(
    stage: 'claim' | 'complete' | 'failure' | 'drain',
    error: unknown,
    job?: CalculationJobRecord
  ) {
    const record =
      typeof error === 'object' && error !== null
        ? (error as { code?: unknown; driverError?: { code?: unknown } })
        : undefined;
    const rawCode = record?.driverError?.code ?? record?.code;
    const code =
      typeof rawCode === 'string' &&
      /^(?:[0-9A-Z]{5}|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EPIPE|ENOTFOUND|EAI_AGAIN)$/.test(
        rawCode
      )
        ? rawCode
        : 'UNKNOWN';
    const transient =
      code.startsWith('08') ||
      [
        '40001',
        '40P01',
        '53300',
        '57P01',
        '57P02',
        '57P03',
        'ECONNRESET',
        'ECONNREFUSED',
        'ETIMEDOUT',
        'EPIPE',
        'ENOTFOUND',
        'EAI_AGAIN',
      ].includes(code);
    const diagnostic = {
      stage,
      code,
      kind: transient
        ? 'transient-persistence'
        : code === 'UNKNOWN'
          ? 'unexpected'
          : 'persistence-error',
      ...(job ? { jobId: job.id, scoreResultId: job.scoreResultId } : {}),
    };
    if (transient) this.logger.warn(diagnostic);
    else this.logger.error(diagnostic);
  }

  private readPositiveIntegerEnv(name: string, fallback: number) {
    const value = Number(process.env[name]);
    return Number.isInteger(value) && value > 0 ? value : fallback;
  }
}
