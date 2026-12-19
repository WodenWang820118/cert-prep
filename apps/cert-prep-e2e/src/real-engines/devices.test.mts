import assert from 'node:assert/strict';
import test from 'node:test';

import { countAnchors } from './anchors.mts';
import {
  ACTIVE_SAMPLE_COUNT,
  adaptersFromRegistry,
  classifyAdapter,
  DEDICATED_VIDEO_BYTES,
  decidePhaseVerdict,
  designedOcrAdapterClass,
  formatAdapterLuid,
  MICROSOFT_VENDOR_ID,
  NVIDIA_VENDOR_ID,
  nvidiaPhaseActivity,
  parseNvidiaSamples,
  parseRegistryAdapterJson,
  parseWindowsSamples,
  sameSpawnedProcess,
  summarizeObservation,
  type GpuAdapter,
} from './devices.mts';
import { redactSecrets } from './redact.mts';
import { backendServeArguments, childEnvironment, keptRunTreeMarker, REAL_ENGINES_TARGET } from './run.mts';

const DEDICATED = '000000000001fa93';
const INTEGRATED = '00000000000000ab';

function adapter(luid: string, adapterClass: GpuAdapter['adapterClass'], vendorId: number | null): GpuAdapter {
  return { luid, adapterClass, description: 'adapter', vendorId };
}

function windowsFixture(): string {
  return [
    'cpu,2026-11-25T00:00:00.000Z,1,10,1,True',
    'worker,2026-11-25T00:00:00.000Z,10:637000000000000000,text-recognition,1.0000000',
    'cpu,2026-11-25T00:00:02.000Z,2,20,1,True',
    'worker,2026-11-25T00:00:02.000Z,10:637000000000000000,text-recognition,1.2000000',
    'gpu,2026-11-25T00:00:02.000Z,owned,' + DEDICATED + ',3D,40,text-recognition',
    'busy,2026-11-25T00:00:02.000Z,10:637000000000000000,' + DEDICATED + ',0,3D,5000000,text-recognition',
    'cpu,2026-11-25T00:00:04.000Z,3,20,1,True',
    'worker,2026-11-25T00:00:04.000Z,10:637000000000000000,text-recognition,2.0000000',
    'gpu,2026-11-25T00:00:04.000Z,owned,' + DEDICATED + ',3D,50,text-recognition',
    'busy,2026-11-25T00:00:04.000Z,10:637000000000000000,' + DEDICATED + ',0,3D,25000000,text-recognition',
    'junk,not,a,sample',
  ].join('\n');
}

test('formats a DirectX adapter LUID high part then low part', () => {
  assert.equal(formatAdapterLuid(0x1fa93n), DEDICATED);
  assert.equal(formatAdapterLuid((0x89abcdefn << 32n) | 0x01234567n), '89abcdef01234567');
  assert.throws(() => formatAdapterLuid(-1n), /out of range/);
});

test('classifies adapters from vendor, description and dedicated video memory', () => {
  assert.equal(
    classifyAdapter({ vendorId: MICROSOFT_VENDOR_ID, dedicatedVideoBytes: DEDICATED_VIDEO_BYTES, description: 'GPU' }),
    'software',
  );
  assert.equal(
    classifyAdapter({
      vendorId: NVIDIA_VENDOR_ID,
      dedicatedVideoBytes: DEDICATED_VIDEO_BYTES,
      description: 'Microsoft Basic Render Driver',
    }),
    'software',
  );
  assert.equal(
    classifyAdapter({ vendorId: NVIDIA_VENDOR_ID, dedicatedVideoBytes: DEDICATED_VIDEO_BYTES, description: 'NVIDIA' }),
    'dedicated',
  );
  assert.equal(
    classifyAdapter({
      vendorId: NVIDIA_VENDOR_ID,
      dedicatedVideoBytes: DEDICATED_VIDEO_BYTES - 1n,
      description: 'NVIDIA',
    }),
    'integrated',
  );
});

test('parses the registry adapter JSON and drops duplicate LUIDs', () => {
  const records = parseRegistryAdapterJson(
    'noise [{"luidQword":"129683","dedicatedVideoBytes":"536870912","vendorId":"4318","description":"NVIDIA"},' +
      '{"luidQword":"129683","dedicatedVideoBytes":"536870912","vendorId":"4318","description":"again"},' +
      '{"luidQword":"nope","dedicatedVideoBytes":"1","vendorId":"1","description":"bad"}]',
  );
  const adapters = adaptersFromRegistry(records);
  assert.equal(adapters.length, 1);
  assert.equal(adapters[0]?.luid, DEDICATED);
  assert.equal(adapters[0]?.adapterClass, 'dedicated');
  assert.equal(adapters[0]?.vendorId, NVIDIA_VENDOR_ID);
  assert.deepEqual(parseRegistryAdapterJson('not json'), []);
});

test('parses Windows and nvidia-smi samples and ignores a BOM and junk', () => {
  const parsed = parseWindowsSamples('\uFEFF' + windowsFixture());
  assert.equal(parsed.cpu.length, 3);
  assert.equal(parsed.gpu.length, 1 + 1);
  assert.equal(parsed.busy.length, 2);
  assert.equal(parsed.workers.length, 3);
  assert.equal(parsed.cpu[0]?.gpuOk, true);
  assert.deepEqual(parseNvidiaSamples('\uFEFF2026/11/25 00:00:02, 80, 1000\nbad\n2026/11/25 00:00:04, 10, 1100\n'), [
    { time: '2026/11/25 00:00:02', utilization: 80, memoryUsedMiB: 1000 },
    { time: '2026/11/25 00:00:04', utilization: 10, memoryUsedMiB: 1100 },
  ]);
});

test('a busy dedicated adapter is the observed device', () => {
  const parsed = parseWindowsSamples(windowsFixture());
  const observation = summarizeObservation({
    ...parsed,
    nvidia: parseNvidiaSamples('2026/11/25 00:00:04, 90, 1000'),
    adapters: [adapter(DEDICATED, 'dedicated', NVIDIA_VENDOR_ID)],
    worker: 'text-recognition',
  });
  assert.equal(observation.observedDevice, 'dedicated-gpu');
  assert.equal(observation.matchingProcessObserved, true);
  assert.equal(observation.conflictingAdapters, false);
  assert.ok((observation.ownedAdapterUse[0]?.busySeconds ?? 0) >= 0.5);
  assert.ok((observation.ownedAdapterUse[0]?.activeSamples ?? 0) >= ACTIVE_SAMPLE_COUNT);
});

test('too few samples, copy engines, conflicts and a huge baseline do not pass as GPU work', () => {
  const oneTick = parseWindowsSamples('cpu,2026-11-25T00:00:00.000Z,1,10,1,True\n');
  assert.equal(
    summarizeObservation({
      ...oneTick,
      nvidia: [],
      adapters: [adapter(DEDICATED, 'dedicated', NVIDIA_VENDOR_ID)],
    }).observedDevice,
    null,
  );

  const copy = parseWindowsSamples(
    [
      'cpu,2026-11-25T00:00:00.000Z,1,10,1,True',
      'worker,2026-11-25T00:00:00.000Z,10:100,text-recognition,1',
      'cpu,2026-11-25T00:00:02.000Z,2,10,1,True',
      'worker,2026-11-25T00:00:02.000Z,10:100,text-recognition,2',
      'gpu,2026-11-25T00:00:02.000Z,owned,' + DEDICATED + ',Copy,90,text-recognition',
      'busy,2026-11-25T00:00:02.000Z,10:100,' + DEDICATED + ',0,Copy,10000000,text-recognition',
    ].join('\n'),
  );
  assert.equal(
    summarizeObservation({
      ...copy,
      nvidia: [],
      adapters: [adapter(DEDICATED, 'dedicated', NVIDIA_VENDOR_ID)],
      worker: 'text-recognition',
    }).observedDevice,
    null,
  );

  const conflict = parseWindowsSamples(
    windowsFixture() +
      '\ngpu,2026-11-25T00:00:02.000Z,owned,' +
      INTEGRATED +
      ',3D,30,text-recognition' +
      '\nbusy,2026-11-25T00:00:02.000Z,11:637000000000000000,' +
      INTEGRATED +
      ',0,3D,5000000,text-recognition' +
      '\nbusy,2026-11-25T00:00:04.000Z,11:637000000000000000,' +
      INTEGRATED +
      ',0,3D,25000000,text-recognition',
  );
  const conflicted = summarizeObservation({
    ...conflict,
    nvidia: [],
    adapters: [adapter(DEDICATED, 'dedicated', NVIDIA_VENDOR_ID), adapter(INTEGRATED, 'integrated', 0x8086)],
    worker: 'text-recognition',
  });
  assert.equal(conflicted.conflictingAdapters, true);
  assert.equal(conflicted.observedDevice, null);

  const huge = parseWindowsSamples(
    [
      'cpu,2026-11-25T00:00:00.000Z,1,10,1,True',
      'worker,2026-11-25T00:00:00.000Z,10:100,text-recognition,1',
      'cpu,2026-11-25T00:00:02.000Z,4,10,1,True',
      'worker,2026-11-25T00:00:02.000Z,10:100,text-recognition,4',
      'busy,2026-11-25T00:00:00.000Z,10:100,' + DEDICATED + ',0,3D,18446744073709551615,text-recognition',
      'busy,2026-11-25T00:00:02.000Z,10:100,' + DEDICATED + ',0,3D,18446744073709551615,text-recognition',
    ].join('\n'),
  );
  const cpu = summarizeObservation({
    ...huge,
    nvidia: [],
    adapters: [adapter(DEDICATED, 'dedicated', NVIDIA_VENDOR_ID)],
    worker: 'text-recognition',
  });
  assert.equal(cpu.observedDevice, 'cpu');
  assert.ok((cpu.ownedAdapterUse[0]?.busySeconds ?? 0) < 0.5);
});

test('the phase verdict passes only when designed, reported and observed agree', () => {
  const parsed = parseWindowsSamples(windowsFixture());
  const adapters = [adapter(DEDICATED, 'dedicated', NVIDIA_VENDOR_ID)];
  const observation = summarizeObservation({
    ...parsed,
    nvidia: parseNvidiaSamples('2026/11/25 00:00:04, 90, 1000'),
    adapters,
    worker: 'text-recognition',
  });
  const pass = decidePhaseVerdict({
    design: { device: 'cuda', observed: 'dedicated-gpu', model: 'tea-asr-1.1-mini', vendor: 'nvidia' },
    reported: { device: 'cuda', model: 'tea-asr-1.1-mini' },
    observation,
  });
  assert.equal(pass.verdict, 'pass');
  assert.deepEqual(pass.reasons, []);

  const wrongVendor = decidePhaseVerdict({
    design: { device: 'cuda', observed: 'dedicated-gpu', vendor: 'nvidia' },
    reported: { device: 'cuda' },
    observation: summarizeObservation({
      ...parsed,
      nvidia: parseNvidiaSamples('2026/11/25 00:00:04, 1, 1'),
      adapters: [adapter(DEDICATED, 'dedicated', 0x8086)],
      worker: 'text-recognition',
    }),
  });
  assert.equal(wrongVendor.verdict, 'mismatch');
  assert.ok(wrongVendor.reasons.some((reason) => reason.includes('designed NVIDIA')));

  const missingNvidia = decidePhaseVerdict({
    design: { device: 'cuda', observed: 'dedicated-gpu', vendor: 'nvidia' },
    reported: { device: 'cuda' },
    observation: summarizeObservation({ ...parsed, nvidia: [], adapters, worker: 'text-recognition' }),
  });
  assert.equal(missingNvidia.verdict, 'not observed');
  assert.ok(missingNvidia.reasons.includes('nvidia-smi produced no samples'));

  const mismatch = decidePhaseVerdict({
    design: { device: 'directml', observed: 'dedicated-gpu', adapterClass: 'dedicated' },
    reported: { device: 'cpu', adapterClass: 'dedicated' },
    observation,
  });
  assert.equal(mismatch.verdict, 'mismatch');
  assert.ok(mismatch.reasons.some((reason) => reason.startsWith('device ')));

  const absent = decidePhaseVerdict({
    design: { device: 'directml', observed: 'dedicated-gpu' },
    reported: {},
    observation: null,
  });
  assert.equal(absent.verdict, 'not observed');
  assert.ok(absent.reasons.includes('device not observed'));
});

const OCR_DESIGN = { device: 'directml', observed: 'dedicated-gpu', adapterClass: 'dedicated' } as const;
const OCR_REPORTED = { device: 'directml', adapterClass: 'dedicated' } as const;
const DEDICATED_AND_INTEGRATED = [
  adapter(DEDICATED, 'dedicated', NVIDIA_VENDOR_ID),
  adapter(INTEGRATED, 'integrated', 0x1002),
];

/** nvidia-smi rows, one per sample: the first is the baseline. A loaded model raises memory by 1.4 GiB. */
const NVIDIA_LOADED = '2026/11/25 00:00:00, 10, 1400\n2026/11/25 00:00:02, 20, 1500\n2026/11/25 00:00:04, 10, 2900';
/** Ambient activity only: within what samples without a GPU worker showed. */
const NVIDIA_AMBIENT = '2026/11/25 00:00:00, 3, 1392\n2026/11/25 00:00:02, 19, 1385\n2026/11/25 00:00:04, 8, 1500';

/** Fast nvidia-smi rows, 250 ms apart, from 00:00:00 on; each entry is [utilization %, memory MiB]. */
function fastRows(rows: readonly (readonly [number, number])[]): string {
  return rows
    .map(([utilization, memory], index) => {
      const milliseconds = String((index * 250) % 1000).padStart(3, '0');
      const seconds = String(Math.floor((index * 250) / 1000)).padStart(2, '0');
      return `2026/11/25 00:00:${seconds}.${milliseconds}, ${utilization}, ${memory}`;
    })
    .join('\n');
}
/** A short worker loads a model for about a second between two 3 s samples, then exits. */
const FAST_LOADED = fastRows([[0, 1392], [0, 1392], [14, 1700], [40, 2800], [30, 2900], [0, 1400], [0, 1392]]);
/** No GPU worker: memory within 126 MiB, one 95 % spike in a single row. */
const FAST_AMBIENT = fastRows([[0, 988], [1, 990], [95, 999], [0, 990], [16, 995], [0, 1100], [0, 990]]);

function ocrDecision(
  lines: readonly string[],
  options: {
    readonly reported?: { readonly device: string; readonly adapterClass: string };
    readonly nvidia?: string;
    readonly fast?: string;
    readonly adapters?: readonly GpuAdapter[];
  } = {},
) {
  return decidePhaseVerdict({
    design: OCR_DESIGN,
    reported: options.reported ?? OCR_REPORTED,
    observation: summarizeObservation({
      ...parseWindowsSamples(lines.join('\n')),
      nvidia: parseNvidiaSamples(options.nvidia ?? NVIDIA_LOADED),
      nvidiaFast: parseNvidiaSamples(options.fast ?? FAST_LOADED),
      adapters: options.adapters ?? DEDICATED_AND_INTEGRATED,
      worker: 'text-recognition',
    }),
  });
}

test('a short worker seen once passes on its memory and nvidia-smi process row', () => {
  const decision = ocrDecision([
    'cpu,2026-11-25T00:00:00.000Z,1,10,1,True',
    'cpu,2026-11-25T00:00:02.000Z,2,30,2,True',
    'worker,2026-11-25T00:00:02.000Z,20:639311616010000000,text-recognition,3.3000000',
    'busy,2026-11-25T00:00:02.000Z,20:639311616010000000,' + DEDICATED + ',0,3D,575105,text-recognition',
    'memory,2026-11-25T00:00:02.000Z,20:639311616010000000,' + DEDICATED + ',1494913024,0,text-recognition',
    'nvidia-process,2026-11-25T00:00:02.000Z,20,text-recognition',
    'cpu,2026-11-25T00:00:04.000Z,2,10,1,True',
  ]);
  assert.equal(decision.verdict, 'pass');
  assert.equal(decision.observed, 'dedicated-gpu');
  assert.equal(decision.workerSampleCount, 1);
  assert.ok(decision.evidence.some((item) => item.includes('MiB held on the dedicated adapter')));
  assert.ok(decision.evidence.some((item) => item.includes('listed by nvidia-smi')));
});

test('a worker the GPU counters credit nothing passes when nvidia-smi lists it, the NVIDIA GPU rose and the runtime agrees', () => {
  const lines = [
    'cpu,2026-11-25T00:00:00.000Z,1,10,1,True',
    'cpu,2026-11-25T00:00:02.000Z,2,30,2,True',
    'worker,2026-11-25T00:00:02.000Z,20:639311616010000000,text-recognition,3',
    'nvidia-process,2026-11-25T00:00:02.000Z,20,text-recognition',
    'cpu,2026-11-25T00:00:04.000Z,3,30,2,True',
    'worker,2026-11-25T00:00:04.000Z,20:639311616010000000,text-recognition,6',
    'nvidia-process,2026-11-25T00:00:04.000Z,20,text-recognition',
  ];
  const decision = ocrDecision(lines);
  assert.equal(decision.verdict, 'pass');
  assert.deepEqual(decision.evidence, [
    'listed by nvidia-smi in 2 sample(s)',
    'NVIDIA GPU memory +1508 MiB, utilization held at 0 % in 7 fast rows',
  ]);

  const reportedCpu = ocrDecision(lines, { reported: { device: 'cpu', adapterClass: 'dedicated' } });
  assert.equal(reportedCpu.verdict, 'mismatch');
  assert.ok(reportedCpu.reasons.includes('device cpu, designed directml'));
});

test('a worker started between the process read and the nvidia-smi read counts as seen', () => {
  const decision = ocrDecision([
    'cpu,2026-11-25T00:00:00.000Z,1,10,1,True',
    'nvidia-process,2026-11-25T00:00:02.000Z,21,text-recognition',
    'cpu,2026-11-25T00:00:02.000Z,1,30,1,True',
    'cpu,2026-11-25T00:00:04.000Z,1,10,1,True',
  ]);
  assert.equal(decision.verdict, 'pass');
  assert.equal(decision.workerSampleCount, 1);
});

test('a real CPU run fails: no GPU evidence over several samples is cpu, and the runtime reports cpu', () => {
  const decision = ocrDecision(
    [
      'cpu,2026-11-25T00:00:00.000Z,1,10,1,True',
      'cpu,2026-11-25T00:00:02.000Z,3,60,2,True',
      'worker,2026-11-25T00:00:02.000Z,20:639311616010000000,text-recognition,2',
      'cpu,2026-11-25T00:00:04.000Z,5,60,2,True',
      'worker,2026-11-25T00:00:04.000Z,20:639311616010000000,text-recognition,4',
    ],
    { reported: { device: 'cpu', adapterClass: 'dedicated' } },
  );
  assert.equal(decision.verdict, 'mismatch');
  assert.equal(decision.observed, 'cpu');
  assert.ok(decision.reasons.includes('observed cpu, designed dedicated-gpu'));
});

test('integrated-GPU evidence fails a dedicated-GPU design, alone or against the nvidia-smi list', () => {
  const header = [
    'cpu,2026-11-25T00:00:00.000Z,1,10,1,True',
    'cpu,2026-11-25T00:00:02.000Z,2,30,2,True',
    'worker,2026-11-25T00:00:02.000Z,20:639311616010000000,text-recognition,3',
  ];
  const engineTime = ocrDecision([
    ...header,
    'busy,2026-11-25T00:00:02.000Z,20:639311616010000000,' + INTEGRATED + ',0,3D,8000000,text-recognition',
    'cpu,2026-11-25T00:00:04.000Z,3,30,2,True',
  ]);
  assert.equal(engineTime.verdict, 'mismatch');
  assert.equal(engineTime.observed, 'integrated-gpu');

  const memoryOnly = ocrDecision([
    ...header,
    'memory,2026-11-25T00:00:02.000Z,20:639311616010000000,' + INTEGRATED + ',0,900000000,text-recognition',
    'cpu,2026-11-25T00:00:04.000Z,3,30,2,True',
  ]);
  assert.equal(memoryOnly.verdict, 'mismatch');
  assert.equal(memoryOnly.observed, 'integrated-gpu');

  const listedElsewhere = ocrDecision([
    ...header,
    'busy,2026-11-25T00:00:02.000Z,20:639311616010000000,' + INTEGRATED + ',0,3D,8000000,text-recognition',
    'nvidia-process,2026-11-25T00:00:02.000Z,20,text-recognition',
    'cpu,2026-11-25T00:00:04.000Z,3,30,2,True',
  ]);
  assert.equal(listedElsewhere.verdict, 'mismatch');
  assert.ok(listedElsewhere.reasons.includes('multiple GPU adapters active'));

  const touchedElsewhere = ocrDecision([
    ...header,
    'busy,2026-11-25T00:00:02.000Z,20:639311616010000000,' + INTEGRATED + ',0,3D,1000000,text-recognition',
    'nvidia-process,2026-11-25T00:00:02.000Z,20,text-recognition',
    'cpu,2026-11-25T00:00:04.000Z,3,30,2,True',
  ]);
  assert.equal(touchedElsewhere.verdict, 'mismatch');
  assert.ok(touchedElsewhere.reasons.includes('multiple GPU adapters active'));
});

test('no evidence is "not observed" with its reason, never cpu', () => {
  const seenOnce = ocrDecision([
    'cpu,2026-11-25T00:00:00.000Z,1,10,1,True',
    'cpu,2026-11-25T00:00:02.000Z,2,30,2,True',
    'worker,2026-11-25T00:00:02.000Z,20:639311616010000000,text-recognition,1.5',
    'cpu,2026-11-25T00:00:04.000Z,2,10,1,True',
  ]);
  assert.equal(seenOnce.verdict, 'not observed');
  assert.equal(seenOnce.observed, 'not observed');
  assert.ok(seenOnce.reasons.includes('device not observed: the worker was seen in 1 sample(s) without GPU evidence'));

  const belowThreshold = ocrDecision([
    'cpu,2026-11-25T00:00:00.000Z,1,10,1,True',
    'cpu,2026-11-25T00:00:02.000Z,2,30,2,True',
    'worker,2026-11-25T00:00:02.000Z,20:639311616010000000,text-recognition,1.5',
    'busy,2026-11-25T00:00:02.000Z,20:639311616010000000,' + DEDICATED + ',0,3D,575105,text-recognition',
    'cpu,2026-11-25T00:00:04.000Z,2,10,1,True',
  ]);
  assert.equal(belowThreshold.verdict, 'not observed');
  assert.ok(belowThreshold.reasons.includes('device not observed: GPU activity stayed below the evidence thresholds'));

  const oneSample = ocrDecision(['cpu,2026-11-25T00:00:00.000Z,1,10,1,True']);
  assert.equal(oneSample.verdict, 'not observed');
  assert.ok(oneSample.reasons.includes('device not observed: the phase has 1 sample(s)'));
});

test('the nvidia-smi list names no adapter when more than one NVIDIA adapter is listed', () => {
  const observation = summarizeObservation({
    ...parseWindowsSamples(
      [
        'cpu,2026-11-25T00:00:00.000Z,1,10,1,True',
        'cpu,2026-11-25T00:00:02.000Z,2,30,2,True',
        'worker,2026-11-25T00:00:02.000Z,20:639311616010000000,text-recognition,3',
        'nvidia-process,2026-11-25T00:00:02.000Z,20,text-recognition',
        'cpu,2026-11-25T00:00:04.000Z,3,30,2,True',
      ].join('\n'),
    ),
    nvidia: [],
    adapters: [adapter(DEDICATED, 'dedicated', NVIDIA_VENDOR_ID), adapter(INTEGRATED, 'dedicated', NVIDIA_VENDOR_ID)],
    worker: 'text-recognition',
  });
  assert.equal(observation.observedDevice, null);
  assert.equal(observation.nvidiaListedSampleCount, 1);
});

const WORKER_TWO_SAMPLES = [
  'cpu,2026-11-25T00:00:00.000Z,1,10,1,True',
  'cpu,2026-11-25T00:00:02.000Z,2,30,2,True',
  'worker,2026-11-25T00:00:02.000Z,20:639311616010000000,text-recognition,3',
  'cpu,2026-11-25T00:00:04.000Z,3,30,2,True',
  'worker,2026-11-25T00:00:04.000Z,20:639311616010000000,text-recognition,6',
];

test('an nvidia-smi listing without per-process work or a rise of the NVIDIA GPU is not observed', () => {
  const decision = ocrDecision(
    [
      ...WORKER_TWO_SAMPLES,
      'nvidia-process,2026-11-25T00:00:02.000Z,20,text-recognition',
      'nvidia-process,2026-11-25T00:00:04.000Z,20,text-recognition',
    ],
    { nvidia: NVIDIA_AMBIENT, fast: FAST_AMBIENT },
  );
  assert.equal(decision.verdict, 'not observed');
  assert.ok(
    decision.reasons.includes(
      'device not observed: nvidia-smi lists the worker, but the per-process counters show no work and in 7 fast rows the NVIDIA GPU rose only +112 MiB and held 0 %',
    ),
  );

  const noFastRows = ocrDecision(
    [...WORKER_TWO_SAMPLES, 'nvidia-process,2026-11-25T00:00:04.000Z,20,text-recognition'],
    { fast: '' },
  );
  assert.equal(noFastRows.verdict, 'not observed');
  assert.ok(noFastRows.reasons.some((reason) => reason.endsWith('no fast nvidia-smi rows were recorded')));

  const heldUtilization = ocrDecision(
    [...WORKER_TWO_SAMPLES, 'nvidia-process,2026-11-25T00:00:02.000Z,20,text-recognition'],
    { nvidia: NVIDIA_AMBIENT, fast: fastRows([[0, 1392], [60, 1400], [70, 1400], [65, 1400], [80, 1400], [2, 1400]]) },
  );
  assert.equal(heldUtilization.verdict, 'pass');
  assert.ok(heldUtilization.evidence.includes('NVIDIA GPU memory +8 MiB, utilization held at 60 % in 6 fast rows'));
});

test('fast nvidia-smi rows: the first is the baseline, utilization counts only when held', () => {
  const rows = parseNvidiaSamples('\uFEFF' + FAST_LOADED + '\nnot a row\n');
  assert.equal(rows.length, 7);
  assert.deepEqual(rows[2], { time: '2026/11/25 00:00:00.500', utilization: 14, memoryUsedMiB: 1700 });
  assert.deepEqual(nvidiaPhaseActivity(rows), { rows: 7, sustainedUtilization: 0, memoryRiseMiB: 1508 });
  assert.deepEqual(nvidiaPhaseActivity(parseNvidiaSamples(FAST_AMBIENT)), {
    rows: 7,
    sustainedUtilization: 0,
    memoryRiseMiB: 112,
  });
  assert.equal(nvidiaPhaseActivity(parseNvidiaSamples(fastRows([[50, 1000]]))), null);
});

test('a short phase is corroborated by the fast rows when the 3 s samples miss the worker', () => {
  const decision = ocrDecision(
    [
      'cpu,2026-11-25T00:00:00.000Z,1,10,1,True',
      'cpu,2026-11-25T00:00:02.000Z,2,30,2,True',
      'worker,2026-11-25T00:00:02.000Z,20:639311616010000000,text-recognition,1.6',
      'memory,2026-11-25T00:00:02.000Z,20:639311616010000000,' + DEDICATED + ',1171456,1200128,text-recognition',
      'nvidia-process,2026-11-25T00:00:02.000Z,20,text-recognition',
      'cpu,2026-11-25T00:00:04.000Z,2,10,1,True',
    ],
    { nvidia: '2026/11/25 00:00:00, 0, 986\n2026/11/25 00:00:02, 14, 1062\n2026/11/25 00:00:04, 0, 986' },
  );
  assert.equal(decision.verdict, 'pass');
  assert.equal(decision.workerSampleCount, 1);
  assert.deepEqual(decision.evidence, [
    'listed by nvidia-smi in 1 sample(s)',
    'NVIDIA GPU memory +1508 MiB, utilization held at 0 % in 7 fast rows',
  ]);
});

test('an NVIDIA design passes on held memory alone and on a corroborated listing alone', () => {
  const speech = (lines: readonly string[]) =>
    decidePhaseVerdict({
      design: { device: 'cuda', observed: 'dedicated-gpu', model: 'tea-asr-1.1-mini', vendor: 'nvidia' },
      reported: { device: 'cuda', model: 'tea-asr-1.1-mini' },
      observation: summarizeObservation({
        ...parseWindowsSamples(lines.join('\n')),
        nvidia: parseNvidiaSamples(NVIDIA_LOADED),
        nvidiaFast: parseNvidiaSamples(FAST_LOADED),
        adapters: DEDICATED_AND_INTEGRATED,
        worker: 'speech-recognition',
      }),
    });
  const speechWorker = WORKER_TWO_SAMPLES.map((line) => line.replace('text-recognition', 'speech-recognition'));
  const memoryOnly = speech([
    ...speechWorker,
    'memory,2026-11-25T00:00:04.000Z,20:639311616010000000,' + DEDICATED + ',2282561536,83886080,speech-recognition',
  ]);
  assert.equal(memoryOnly.verdict, 'pass');
  assert.deepEqual(memoryOnly.evidence, ['2257 MiB held on the dedicated adapter']);

  const listingOnly = speech([...speechWorker, 'nvidia-process,2026-11-25T00:00:04.000Z,20,speech-recognition']);
  assert.equal(listingOnly.verdict, 'pass');
  assert.equal(listingOnly.evidence[0], 'listed by nvidia-smi in 1 sample(s)');
});

test('dedicated-GPU memory alone passes OCR; memory on two adapters conflicts', () => {
  const memoryOnly = ocrDecision(
    [
      ...WORKER_TWO_SAMPLES,
      'memory,2026-11-25T00:00:04.000Z,20:639311616010000000,' + DEDICATED + ',1494913024,0,text-recognition',
    ],
    { nvidia: NVIDIA_AMBIENT, fast: FAST_AMBIENT },
  );
  assert.equal(memoryOnly.verdict, 'pass');
  assert.equal(memoryOnly.observed, 'dedicated-gpu');

  const twoAdapters = ocrDecision([
    ...WORKER_TWO_SAMPLES,
    'memory,2026-11-25T00:00:04.000Z,20:639311616010000000,' + DEDICATED + ',1494913024,0,text-recognition',
    'memory,2026-11-25T00:00:04.000Z,20:639311616010000000,' + INTEGRATED + ',0,600000000,text-recognition',
  ]);
  assert.equal(twoAdapters.verdict, 'mismatch');
  assert.ok(twoAdapters.reasons.includes('multiple GPU adapters active'));
});

test('GPU signals below the evidence thresholds are "not observed", never cpu', () => {
  const twoNvidia = [adapter(DEDICATED, 'dedicated', NVIDIA_VENDOR_ID), adapter(INTEGRATED, 'dedicated', NVIDIA_VENDOR_ID)];
  const listedOnSeveral = ocrDecision(
    [...WORKER_TWO_SAMPLES, 'nvidia-process,2026-11-25T00:00:04.000Z,20,text-recognition'],
    { adapters: twoNvidia },
  );
  assert.equal(listedOnSeveral.verdict, 'not observed');
  assert.ok(
    listedOnSeveral.reasons.includes(
      'device not observed: nvidia-smi lists the worker, but more than one NVIDIA adapter is listed',
    ),
  );

  const smallMemory = ocrDecision(
    [
      ...WORKER_TWO_SAMPLES,
      'memory,2026-11-25T00:00:04.000Z,20:639311616010000000,' + DEDICATED + ',107552768,0,text-recognition',
    ],
    { adapters: twoNvidia },
  );
  assert.equal(smallMemory.verdict, 'not observed');
  assert.ok(smallMemory.reasons.includes('device not observed: GPU activity stayed below the evidence thresholds'));
});

test('what the worker held in the first sample is not evidence for the phase', () => {
  const decision = ocrDecision(
    [
      'cpu,2026-11-25T00:00:00.000Z,1,10,1,True',
      'worker,2026-11-25T00:00:00.000Z,20:639311616010000000,text-recognition,1',
      'memory,2026-11-25T00:00:00.000Z,20:639311616010000000,' + DEDICATED + ',1494913024,0,text-recognition',
      'nvidia-process,2026-11-25T00:00:00.000Z,20,text-recognition',
      ...WORKER_TWO_SAMPLES.slice(1),
    ],
    { nvidia: NVIDIA_AMBIENT, fast: FAST_AMBIENT },
  );
  assert.notEqual(decision.verdict, 'pass');
  assert.equal(decision.observed, 'cpu');
});

test('a CPU run fails even when the runtime claims DirectML on the dedicated adapter', () => {
  const decision = ocrDecision(WORKER_TWO_SAMPLES, { nvidia: NVIDIA_AMBIENT, fast: FAST_AMBIENT });
  assert.equal(decision.verdict, 'mismatch');
  assert.equal(decision.reported, 'directml dedicated');
  assert.ok(decision.reasons.includes('observed cpu, designed dedicated-gpu'));
});

test('a sample with unreadable GPU counters leaves the phase "not observed"', () => {
  const decision = ocrDecision([
    ...WORKER_TWO_SAMPLES.map((line) => line.replace('2,30,2,True', '2,30,2,False')),
    'memory,2026-11-25T00:00:04.000Z,20:639311616010000000,' + DEDICATED + ',1494913024,0,text-recognition',
  ]);
  assert.equal(decision.verdict, 'not observed');
  assert.ok(decision.reasons.includes('device not observed: the GPU counters were not readable in every sample'));
});

test('anchor comparison is NFKC with collapsed whitespace, and secrets are redacted', () => {
  const counted = countAnchors('Ａ\u3000Ｂ   c', ['A B', 'c', 'missing', '   ']);
  assert.deepEqual(counted, { found: 2, expected: 4 });
  assert.equal(redactSecrets('token abcdefghijkl and short ab', ['abcdefghijkl', 'ab']), 'token [token] and short ab');
});

test('directml OCR is designed for the dedicated adapter when the list has one', () => {
  assert.equal(designedOcrAdapterClass(['integrated', 'software', 'dedicated']), 'dedicated');
  assert.equal(designedOcrAdapterClass(['software', 'integrated']), 'integrated');
  assert.equal(designedOcrAdapterClass([]), 'integrated');
  const parsed = parseWindowsSamples(windowsFixture());
  const observation = summarizeObservation({
    ...parsed,
    nvidia: [],
    adapters: [adapter(DEDICATED, 'dedicated', NVIDIA_VENDOR_ID), adapter(INTEGRATED, 'integrated', 0x8086)],
    worker: 'text-recognition',
  });
  const disagreed = decidePhaseVerdict({
    design: {
      device: 'directml',
      observed: 'dedicated-gpu',
      adapterClass: designedOcrAdapterClass(['dedicated', 'integrated']),
    },
    reported: { device: 'directml', adapterClass: 'integrated' },
    observation,
  });
  assert.equal(disagreed.verdict, 'mismatch');
  assert.ok(disagreed.reasons.some((reason) => reason.includes('adapter integrated, designed dedicated')));
});

test('a pid may be killed only while the child is still running and the creation time matches', () => {
  assert.equal(sameSpawnedProcess({ stillRunning: true, recordedCreation: '100', liveCreation: '100' }), true);
  assert.equal(sameSpawnedProcess({ stillRunning: false, recordedCreation: '100', liveCreation: '100' }), false);
  assert.equal(sameSpawnedProcess({ stillRunning: true, recordedCreation: '100', liveCreation: '200' }), false);
  assert.equal(sameSpawnedProcess({ stillRunning: true, recordedCreation: '100', liveCreation: null }), false);
  assert.equal(sameSpawnedProcess({ stillRunning: true, recordedCreation: null, liveCreation: '100' }), false);
  assert.equal(sameSpawnedProcess({ stillRunning: true, recordedCreation: '', liveCreation: '' }), false);
});

test('child environments drop ambient engine controls and package tokens', () => {
  const filtered = childEnvironment(
    {
      Path: 'C:\\Windows',
      CAPTURE_OCR_DEVICE: 'cpu',
      CAPTURE_ENGINE_CACHE_DIR: 'D:\\cache',
      OLLAMA_NUM_GPU: '0',
      OLLAMA_MODELS: 'D:\\ambient-models',
      CERT_PREP_API_TOKEN: 'ambient-token-value',
      GITHUB_PACKAGES_TOKEN: 'ghp_ambient_packages',
      GITHUB_TOKEN: 'ghp_installer',
      TEMP: 'C:\\Temp',
    },
    {
      CAPTURE_PORT: '9',
      OLLAMA_MODELS: 'D:\\run-models',
      CERT_PREP_API_TOKEN: 'run-token-value',
    },
  );
  assert.equal(filtered['Path'], 'C:\\Windows');
  assert.equal(filtered['TEMP'], 'C:\\Temp');
  assert.equal(filtered['CAPTURE_ENGINE_CACHE_DIR'], 'D:\\cache');
  assert.equal(filtered['CAPTURE_OCR_DEVICE'], undefined);
  assert.equal(filtered['OLLAMA_NUM_GPU'], undefined);
  assert.equal(filtered['GITHUB_PACKAGES_TOKEN'], undefined);
  assert.equal(filtered['GITHUB_TOKEN'], undefined);
  assert.equal(filtered['CAPTURE_PORT'], '9');
  assert.equal(filtered['OLLAMA_MODELS'], 'D:\\run-models');
  assert.equal(filtered['CERT_PREP_API_TOKEN'], 'run-token-value');

  const installer = childEnvironment(
    { GITHUB_TOKEN: 'ghp_installer', GH_TOKEN: 'ghp_alt', GITHUB_PACKAGES_TOKEN: 'ghp_ambient_packages', CAPTURE_OCR_DEVICE: 'cpu' },
    { CAPTURE_ENGINE_CACHE_DIR: 'D:\\override-cache' },
    { githubToken: true },
  );
  assert.equal(installer['GITHUB_TOKEN'], 'ghp_installer');
  assert.equal(installer['GH_TOKEN'], 'ghp_alt');
  assert.equal(installer['GITHUB_PACKAGES_TOKEN'], undefined);
  assert.equal(installer['CAPTURE_OCR_DEVICE'], undefined);
  assert.equal(installer['CAPTURE_ENGINE_CACHE_DIR'], 'D:\\override-cache');
});

test('the orchestrator appends the backend port and marks the run tree kept', () => {
  assert.equal(REAL_ENGINES_TARGET, 'cert-prep-e2e:smoke-real-engines-dev-server');
  assert.equal(backendServeArguments(9100), '--args=--port=9100');
  assert.throws(() => backendServeArguments(0), /port/);
  assert.deepEqual(keptRunTreeMarker('2026-11-25T00:00:00.000Z'), {
    schemaVersion: 1,
    createdAt: '2026-11-25T00:00:00.000Z',
    target: 'cert-prep-e2e:smoke-real-engines-dev-server',
    reason: 'real engine installs',
  });
});
