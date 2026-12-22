/**
 * Pure half of the text recognition benchmark: page times from the capture
 * events, memory peaks from the device samples, and the median and range of
 * the measured rounds. Nothing here sees recognized text.
 */
import type { AdapterClass, ObservedDevice } from './devices.mts';

export type ComputeDevice = 'dedicated' | 'integrated' | 'cpu';

export interface PageEvent {
  readonly atMs: number;
  readonly pagesDone: number;
}

export interface CaptureTimes {
  /** From the runtime reporting the page count, before any OCR work, to the first page. */
  readonly engineToFirstPageMs: number;
  /** From the upload to the first page, and to the review the user can open. */
  readonly firstPageMs: number;
  readonly laterPageMs: number;
  readonly totalMs: number;
}

/** Later pages are averaged over the time from the first page to the last one. */
export function captureTimes(input: {
  readonly startedMs: number;
  readonly reviewReadyMs: number;
  readonly pages: readonly PageEvent[];
}): CaptureTimes {
  const known = input.pages.find((event) => event.pagesDone === 0);
  const first = input.pages.find((event) => event.pagesDone >= 1);
  const last = input.pages.at(-1);
  if (!known || !first || !last || last.pagesDone <= first.pagesDone) {
    throw new Error('The capture events do not show each page.');
  }
  return {
    engineToFirstPageMs: first.atMs - known.atMs,
    firstPageMs: first.atMs - input.startedMs,
    laterPageMs: (last.atMs - first.atMs) / (last.pagesDone - first.pagesDone),
    totalMs: input.reviewReadyMs - input.startedMs,
  };
}

export interface MemoryPeaks {
  readonly runtimeMiB: number;
  readonly workerMiB: number;
  readonly gpuDedicatedMiB: number;
  readonly gpuSharedMiB: number;
}

/**
 * Reads the sampler's memory lines:
 * `working-set,<time>,<pid:ticks>,<worker>,<bytes>` and
 * `memory,<time>,<pid:ticks>,<luid>,<dedicated bytes>,<shared bytes>,<worker>`.
 * A peak is the largest sum over the processes of one sample; GPU memory is the OCR worker's.
 */
export function memoryPeaks(samples: string): MemoryPeaks {
  const sums = { runtime: new Map<string, number>(), worker: new Map<string, number>(), dedicated: new Map<string, number>(), shared: new Map<string, number>() };
  const add = (sum: Map<string, number>, time: string, value: string | undefined): void => {
    sum.set(time, (sum.get(time) ?? 0) + Number(value));
  };
  for (const line of samples.replace(/^\uFEFF/u, '').split(/\r?\n/u)) {
    const fields = line.trim().split(',');
    const time = fields[1] ?? '';
    if (fields[0] === 'working-set' && fields.length === 5) {
      add(fields[3] === 'text-recognition' ? sums.worker : sums.runtime, time, fields[4]);
    } else if (fields[0] === 'memory' && fields.length === 7 && fields[6] === 'text-recognition') {
      add(sums.dedicated, time, fields[4]);
      add(sums.shared, time, fields[5]);
    }
  }
  const peak = (sum: Map<string, number>): number => Math.round(Math.max(0, ...sum.values()) / 1024 / 1024);
  return {
    runtimeMiB: peak(sums.runtime),
    workerMiB: peak(sums.worker),
    gpuDedicatedMiB: peak(sums.dedicated),
    gpuSharedMiB: peak(sums.shared),
  };
}

export interface BenchmarkRound {
  readonly runtimeReadyMs: number;
  /** The first capture of a runtime starts the OCR worker and loads the models. */
  readonly cold: CaptureTimes;
  /** The second one uses the worker that is already loaded. */
  readonly warm: CaptureTimes;
  readonly memory: MemoryPeaks;
  readonly cleanupMs: number;
  readonly linesFound: number;
  readonly observed: ObservedDevice | null;
  /** What the samples showed, or why they show no device. */
  readonly evidence: readonly string[];
}

export interface Spread {
  readonly median: number;
  readonly min: number;
  readonly max: number;
}

export function spread(values: readonly number[]): Spread {
  if (values.length === 0) throw new Error('No values were measured.');
  const sorted = [...values].sort((left, right) => left - right);
  const at = (index: number): number => sorted[index] ?? 0;
  const middle = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 1 ? at(middle) : (at(middle - 1) + at(middle)) / 2;
  return { median: Math.round(median), min: Math.round(at(0)), max: Math.round(at(sorted.length - 1)) };
}

/** Model ready: what the first page of a cold capture takes longer than that of a warm one. */
export function summarizeRounds(rounds: readonly BenchmarkRound[]): Readonly<Record<string, Spread>> {
  const over = (read: (round: BenchmarkRound) => number): Spread => spread(rounds.map(read));
  return {
    runtimeReadyMs: over((round) => round.runtimeReadyMs),
    modelReadyMs: over((round) => round.cold.engineToFirstPageMs - round.warm.engineToFirstPageMs),
    coldFirstPageMs: over((round) => round.cold.firstPageMs),
    coldTotalMs: over((round) => round.cold.totalMs),
    warmFirstPageMs: over((round) => round.warm.firstPageMs),
    warmLaterPageMs: over((round) => round.warm.laterPageMs),
    warmTotalMs: over((round) => round.warm.totalMs),
    runtimeMemoryMiB: over((round) => round.memory.runtimeMiB),
    workerMemoryMiB: over((round) => round.memory.workerMiB),
    gpuDedicatedMemoryMiB: over((round) => round.memory.gpuDedicatedMiB),
    gpuSharedMemoryMiB: over((round) => round.memory.gpuSharedMiB),
    cleanupMs: over((round) => round.cleanupMs),
    linesFound: over((round) => round.linesFound),
  };
}

const observedByDevice: Readonly<Record<ComputeDevice, ObservedDevice>> = {
  dedicated: 'dedicated-gpu',
  integrated: 'integrated-gpu',
  cpu: 'cpu',
};

/** Why the measured numbers do not belong to the expected device; empty when they do. */
export function deviceProblems(input: {
  readonly expected: ComputeDevice;
  readonly mode: string | null;
  readonly adapterClass: AdapterClass | string | null;
  readonly observed: readonly Pick<BenchmarkRound, 'observed' | 'evidence'>[];
}): readonly string[] {
  const problems: string[] = [];
  const expectedMode = input.expected === 'cpu' ? 'cpu-fallback' : 'gpu';
  if (input.mode !== expectedMode) problems.push(`mode ${input.mode ?? 'not reported'}, expected ${expectedMode}`);
  if (input.expected !== 'cpu' && input.adapterClass !== input.expected) {
    problems.push(`adapter ${input.adapterClass ?? 'not reported'}, expected ${input.expected}`);
  }
  for (const [index, { observed, evidence }] of input.observed.entries()) {
    if (observed !== observedByDevice[input.expected]) {
      problems.push(`round ${index + 1} observed ${observed ?? 'no device'} (${evidence.join('; ')}), expected ${observedByDevice[input.expected]}`);
    }
  }
  return problems;
}
