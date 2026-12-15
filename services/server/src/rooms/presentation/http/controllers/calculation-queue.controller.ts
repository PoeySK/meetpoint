import {
  Controller,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { CalculationJobRunner } from '../../../application/calculation-job.runner';

@Controller('internal/calculation-jobs')
export class CalculationQueueController {
  constructor(private readonly runner: CalculationJobRunner) {}

  @Post(':jobId')
  @HttpCode(200)
  async consume(
    @Param('jobId', new ParseUUIDPipe({ version: '4' })) jobId: string
  ) {
    if (process.env.VERCEL !== '1') throw new NotFoundException();
    return { state: await this.runner.processQueuedJob(jobId) };
  }
}
