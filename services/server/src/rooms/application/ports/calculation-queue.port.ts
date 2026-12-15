export const CALCULATION_QUEUE = Symbol('CALCULATION_QUEUE');

export interface CalculationQueuePort {
  publish(jobId: string): Promise<void>;
}
