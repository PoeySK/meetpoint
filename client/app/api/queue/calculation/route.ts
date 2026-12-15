import { handleCallback } from "@vercel/queue";

type CalculationMessage = { jobId?: string; publishedAt?: number };

const missingJobGraceMs = 6 * 60 * 1000;

export const runtime = "nodejs";

const processCalculation = handleCallback<CalculationMessage>(async (message) => {
  if (
    !message ||
    typeof message.jobId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(message.jobId) ||
    typeof message.publishedAt !== "number" ||
    !Number.isFinite(message.publishedAt)
  ) return;

  const origin = process.env.MEETPOINT_API_URL;
  const secret = process.env.API_PROXY_SHARED_SECRET;
  if (!origin || !secret) throw new Error("Calculation API binding is unavailable");

  const response = await fetch(new URL(`/internal/calculation-jobs/${message.jobId}`, origin), {
    method: "POST",
    headers: { "x-meetpoint-proxy-secret": secret },
    redirect: "error",
    signal: AbortSignal.timeout(45_000),
  });
  if (!response.ok) throw new Error("Calculation API failed");

  const result: { state?: string } = await response.json();
  if (result.state === "finished") return;
  // An enqueue can succeed while its DB transaction rolls back or is still committing.
  if (result.state === "missing" && Date.now() - message.publishedAt >= missingJobGraceMs) return;
  throw new Error("Calculation job has not reached a final state");
}, {
  visibilityTimeoutSeconds: 60,
  retry: () => ({ afterSeconds: 10 }),
});

export function POST(request: Request) {
  return processCalculation(request);
}
