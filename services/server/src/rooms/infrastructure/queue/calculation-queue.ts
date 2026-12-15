import { ServiceUnavailableException } from '@nestjs/common';
import { send } from '@vercel/queue';
import type { CalculationQueuePort } from '../../application/ports/calculation-queue.port';

export const calculationQueue: CalculationQueuePort = {
  async publish(jobId) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error('Queue publish timed out')),
        5000
      );
    });
    try {
      await Promise.race([
        send(
          'meetpoint-calculations',
          { jobId, publishedAt: Date.now() },
          { idempotencyKey: jobId, delaySeconds: 2 }
        ),
        timeout,
      ]);
    } catch {
      throw new ServiceUnavailableException('CALCULATION_QUEUE_UNAVAILABLE');
    } finally {
      clearTimeout(timer);
    }
  },
};
