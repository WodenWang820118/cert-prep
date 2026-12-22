import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import test from 'node:test';

import { BENCHMARK_PAGES, benchmarkLines } from './benchmark-document.mts';
import { closeRuntime, saveOutcome } from './text-recognition-benchmark.mts';
import type { OwnedProcess } from './run.mts';
import {
  captureTimes,
  deviceProblems,
  memoryPeaks,
  pageEvent,
  sampledProcesses,
  spread,
  summarizeRounds,
  type BenchmarkRound,
} from './text-recognition-benchmark-report.mts';

const MIB = 1024 * 1024;

function pages(knownMs: number, firstMs: number, laterMs: number, count: number) {
  return [
    { atMs: knownMs, pagesDone: 0, pagesTotal: count },
    ...Array.from({ length: count }, (_, index) => ({ atMs: firstMs + index * laterMs, pagesDone: index + 1, pagesTotal: count })),
  ];
}

function round(coldFirstMs: number, warmFirstMs: number): BenchmarkRound {
  const times = (firstMs: number) =>
    captureTimes({ startedMs: 0, reviewReadyMs: firstMs + 1_000, pages: pages(100, firstMs, 200, 4), pageCount: 4 });
  return {
    runtimeReadyMs: 1_000,
    cold: times(coldFirstMs),
    warm: times(warmFirstMs),
    memory: { runtimeMiB: 1, workerMiB: 2, gpuDedicatedMiB: 3, gpuSharedMiB: 4 },
    cleanupMs: 50,
    linesFound: 10,
    observed: 'dedicated-gpu',
    evidence: [],
  };
}

test('page times come from the events of one capture', () => {
  assert.deepEqual(captureTimes({ startedMs: 1_000, reviewReadyMs: 6_000, pages: pages(1_200, 2_200, 300, 10), pageCount: 10 }), {
    engineToFirstPageMs: 1_000,
    firstPageMs: 1_200,
    laterPageMs: 300,
    totalMs: 5_000,
  });
});

test('only a page checkpoint gives a page its time', () => {
  const checkpoint = { eventType: 'checkpoint', stage: 'extracting', createdAt: '2026-11-25T00:00:01.250Z', pagesDone: 3, pagesTotal: 10 };
  assert.deepEqual(pageEvent(checkpoint), { atMs: Date.UTC(2026, 10, 25, 0, 0, 1, 250), pagesDone: 3, pagesTotal: 10 });
  assert.equal(pageEvent({ ...checkpoint, pagesDone: null, pagesTotal: null }), null);
  assert.equal(pageEvent({ ...checkpoint, stage: 'awaiting_structuring' }), null);
  assert.equal(pageEvent({ ...checkpoint, eventType: 'segment', pagesDone: 10 }), null);
  assert.equal(pageEvent({ ...checkpoint, eventType: 'resync_required', stage: 'resync', pagesDone: 10 }), null);
  assert.equal(pageEvent(null), null);
});

test('events that do not show every page are not a measurement', () => {
  const all = pages(100, 200, 10, 10);
  const measure = (events: typeof all) => () => captureTimes({ startedMs: 0, reviewReadyMs: 1_000, pages: events, pageCount: 10 });
  assert.doesNotThrow(measure(all));
  assert.throws(measure([]), /10 pages: none/u);
  assert.throws(measure(all.slice(1)), /10 pages/u);
  assert.throws(measure(all.slice(0, -1)), /10 pages/u);
  assert.throws(measure(all.filter((event) => event.pagesDone !== 1)), /10 pages/u);
  assert.throws(measure(all.filter((event) => event.pagesDone !== 5)), /10 pages/u);
  assert.throws(measure([...all, { atMs: 900, pagesDone: 10, pagesTotal: 10 }]), /10 pages/u);
  assert.throws(measure(pages(100, 200, 10, 9)), /10 pages/u);
});

test('a time that is missing or out of order is not a measurement', () => {
  const all = pages(100, 200, 10, 10);
  const measure = (events: typeof all, startedMs = 0, reviewReadyMs = 1_000) => () =>
    captureTimes({ startedMs, reviewReadyMs, pages: events, pageCount: 10 });
  const withTime = (page: number, atMs: number) => all.map((event) => (event.pagesDone === page ? { ...event, atMs } : event));
  assert.throws(measure(withTime(4, Number.NaN)), /missing or out of order/u);
  assert.throws(measure(withTime(4, 5)), /missing or out of order/u);
  assert.throws(measure(all, 150), /missing or out of order/u);
  assert.throws(measure(all, 0, 250), /missing or out of order/u);
});

function startedRuntime(): OwnedProcess {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => undefined, 1000)'], { stdio: 'ignore', windowsHide: true });
  return { name: 'runtime', child, creationTime: null };
}

test('a runtime that does not stop is a failure and stays owned', async () => {
  const runtime = startedRuntime();
  const owned = [runtime];
  try {
    await assert.rejects(closeRuntime(owned, runtime, [], { waitMs: 50, stop: () => undefined }), /did not stop/u);
    assert.deepEqual(owned, [runtime]);
  } finally {
    runtime.child.kill();
    await once(runtime.child, 'exit');
  }
  await assert.rejects(closeRuntime(owned, runtime, []), /ended before it was stopped/u);
});

test('a stopped runtime is released, and a reused process number does not hold it up', async () => {
  const runtime = startedRuntime();
  const other = { ...runtime, name: 'backend' };
  const owned = [other, runtime];
  const reused = { pid: process.pid, creationTicks: '1' };
  const stop = (): void => void runtime.child.kill();
  const cleanupMs = await closeRuntime(owned, runtime, [reused], { waitMs: 10_000, stop, creationTicksOf: () => '2' });
  assert.ok(cleanupMs < 10_000);
  assert.deepEqual(owned, [other]);
});

test('a worker that outlives the runtime is a failure', async () => {
  const runtime = startedRuntime();
  const owned = [runtime];
  const worker = { pid: process.pid, creationTicks: '1' };
  const stop = (): void => void runtime.child.kill();
  await assert.rejects(closeRuntime(owned, runtime, [worker], { waitMs: 200, stop, creationTicksOf: () => '1' }), /process of Capture Runtime did not stop/u);
  assert.deepEqual(owned, [runtime]);
});

test('only the sampled process is ended, not a program that took over its number', async () => {
  for (const [later, ended] of [['1', true], ['2', false], [null, false]] as const) {
    const runtime = startedRuntime();
    const stopped: number[] = [];
    const stop = (pid: number): void => {
      stopped.push(pid);
      if (pid === runtime.child.pid) runtime.child.kill();
    };
    const readings: (string | null)[] = ['1', later];
    const creationTicksOf = (): string | null => readings.shift() ?? null;
    const worker = { pid: process.pid, creationTicks: '1' };
    await assert.rejects(closeRuntime([runtime], runtime, [worker], { waitMs: 200, stop, creationTicksOf }), /did not stop/u);
    assert.equal(stopped.includes(process.pid), ended);
  }
});

test('the sampled processes keep their creation time', () => {
  const samples = ['working-set,t1,7:1,runtime-tree,5', 'worker,t1,7:1,runtime-tree,0.1', 'worker,t2,7:1,runtime-tree,0.2', 'worker,t2,7:9,text-recognition,0.2'];
  assert.deepEqual(sampledProcesses(samples.join('\r\n')), [
    { pid: 7, creationTicks: '1' },
    { pid: 7, creationTicks: '9' },
  ]);
});

test('a failed run leaves the last valid record alone', async () => {
  const root = await mkdtemp(join(tmpdir(), 'benchmark-'));
  try {
    const read = async (name: string): Promise<unknown> => JSON.parse(await readFile(join(root, name), 'utf8'));
    const saved = await saveOutcome(root, { expected: 'integrated' }, { record: { round: 1 }, failures: [] });
    assert.deepEqual([saved.valid, basename(saved.file)], [true, 'text-recognition-integrated.json']);

    const wrongDevice = await saveOutcome(root, { expected: 'integrated' }, { record: { round: 2 }, failures: ['round 1 observed cpu'] });
    assert.deepEqual([wrongDevice.valid, basename(wrongDevice.file)], [false, 'text-recognition-integrated.failed.json']);
    assert.deepEqual(await read('text-recognition-integrated.json'), { round: 1 });
    const failed = (await read('text-recognition-integrated.failed.json')) as Record<string, unknown>;
    assert.deepEqual(failed['failures'], ['round 1 observed cpu']);
    assert.deepEqual(failed['measured'], { round: 2 });
    assert.equal(failed['summary'], undefined);

    const stopped = await saveOutcome(root, { expected: 'cpu', runtimeCommand: ['other'] }, { record: null, failures: ['stopped'] });
    assert.equal(basename(stopped.file), 'text-recognition-cpu-substitute.failed.json');
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

test('a memory peak is the largest sum over the processes of one sample', () => {
  const samples = [
    `working-set,t1,1:1,runtime-tree,${100 * MIB}`,
    `working-set,t1,2:1,text-recognition,${200 * MIB}`,
    `working-set,t1,3:1,text-recognition,${50 * MIB}`,
    `working-set,t2,2:1,text-recognition,${220 * MIB}`,
    `memory,t1,2:1,0000000000000001,${300 * MIB},${10 * MIB},text-recognition`,
    `memory,t2,2:1,0000000000000001,${280 * MIB},${30 * MIB},text-recognition`,
    `memory,t2,1:1,0000000000000001,${900 * MIB},0,runtime-tree`,
    'cpu,t1,1,1,2,True',
  ].join('\r\n');
  assert.deepEqual(memoryPeaks(samples), { runtimeMiB: 100, workerMiB: 250, gpuDedicatedMiB: 300, gpuSharedMiB: 30 });
  assert.deepEqual(memoryPeaks(''), { runtimeMiB: 0, workerMiB: 0, gpuDedicatedMiB: 0, gpuSharedMiB: 0 });
});

test('the summary gives the median and the range of the rounds', () => {
  assert.deepEqual(spread([30, 10, 20]), { median: 20, min: 10, max: 30 });
  assert.deepEqual(spread([10, 20]), { median: 15, min: 10, max: 20 });
  assert.throws(() => spread([]));
  const summary = summarizeRounds([round(5_100, 600), round(7_100, 600), round(6_100, 700)]);
  assert.deepEqual(summary['modelReadyMs'], { median: 5_400, min: 4_500, max: 6_500 });
  assert.deepEqual(summary['warmLaterPageMs'], { median: 200, min: 200, max: 200 });
});

test('numbers count only when the reported and the observed device are the expected one', () => {
  const gpu = { mode: 'gpu', adapterClass: 'dedicated' };
  const seen = (...devices: readonly BenchmarkRound['observed'][]) => devices.map((observed) => ({ observed, evidence: ['why'] }));
  assert.deepEqual(deviceProblems({ expected: 'dedicated', ...gpu, observed: seen('dedicated-gpu') }), []);
  assert.deepEqual(deviceProblems({ expected: 'cpu', mode: 'cpu-fallback', adapterClass: 'unknown', observed: seen('cpu') }), []);
  assert.equal(deviceProblems({ expected: 'integrated', ...gpu, observed: seen('integrated-gpu') }).length, 1);
  assert.equal(deviceProblems({ expected: 'cpu', ...gpu, observed: seen('cpu') }).length, 1);
  const problems = deviceProblems({ expected: 'dedicated', ...gpu, observed: seen('dedicated-gpu', null, 'integrated-gpu') });
  assert.equal(problems.length, 2);
  assert.match(problems[0] ?? '', /^round 2 .*why/u);
});

test('every line of the benchmark document is different', () => {
  const lines = benchmarkLines();
  assert.equal(new Set(lines).size, lines.length);
  assert.equal(lines.length % BENCHMARK_PAGES, 0);
});
