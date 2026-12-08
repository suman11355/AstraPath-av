import type { BenchmarkReport, MetricsBundle, Scenario, SimRunSummary, SimulationControlCommand } from '@adaptive-av/shared';

const BASE = '/api';

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error((body as { message?: string })?.message ?? `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getScenarios: () => req<{ scenarios: Scenario[] }>('/scenarios'),
  getRuns: () => req<{ runs: SimRunSummary[] }>('/results'),
  command: (command: SimulationControlCommand) =>
    req<{ ok: boolean }>('/sim/command', { method: 'POST', body: JSON.stringify(command) }),
  getState: () => req<{ frame: unknown }>('/sim/state'),
  getHealth: () => req<{ status: string }>('/sim/health'),
  getMetrics: (runId: string) => req<{ metrics: MetricsBundle }>(`/results/${runId}`),
  getBenchmark: () => req<{ report: BenchmarkReport | null }>('/benchmark'),
  runBenchmark: (opts?: { seeds?: number[]; scenarioIds?: string[]; maxSimSeconds?: number }) =>
    req<{ report: BenchmarkReport }>('/benchmark', { method: 'POST', body: JSON.stringify(opts ?? {}) }),
};