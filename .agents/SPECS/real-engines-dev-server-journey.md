# Cert Prep Real-Engine Dev-Server Journey

## Purpose

`cert-prep-e2e:smoke-real-engines-dev-server` proves Cert Prep's integration
with the pinned Capture Runtime release on the dev server: the Angular app and
the backend in dev mode, headless Chromium, and the published runtime. Real text recognition,
speech recognition and Cert-owned Ollama each run, and each phase passes only
when the designed device, the device the product reports, and the device
observed on the machine agree.

The target is manual and local. It is not part of `pnpm ci:local` or GitHub
CI. `cert-prep-e2e:real-engines-unit-test` covers the pure parsing and verdict
only.

The packaged app alone proves the Tauri host, sidecar launch through the
launcher crate, WebView2, installer contents, and exit cleanup of an installed
build. This journey does not.

## Inputs

- `CERT_PREP_REAL_ENGINES_ROOT`: short absolute directory outside the
  workspace, such as `C:\cpl1`. The run tree is `<root>/run-<UTC timestamp>`
  and is kept. Delete it by hand.
- `CERT_PREP_REAL_ENGINES_PDF`, `CERT_PREP_REAL_ENGINES_IMAGE`,
  `CERT_PREP_REAL_ENGINES_RECORDING`: the scanned PDF, the image and the
  recording. Each has `<file>.expected.json` beside it:
  `{"schemaVersion": 1, "rawTextIncludes": ["...", ...]}`. Anchors are
  verbatim and stay private. Comparison uses one normalization: NFKC, then
  collapsed whitespace.
- `CERT_PREP_REAL_ENGINES_SPEECH_MODEL`: optional. Default `tea-asr-1.1-mini`,
  the model of the `speech-recognition` pack. `tea-asr-1.1` needs the optional
  `speech-recognition-high-accuracy` unit, which the journey does not install,
  so its recording fails with `requirement_unavailable`.
- `CERT_PREP_REAL_ENGINES_OLLAMA_MODELS`: optional models directory to reuse.
  When omitted, the run tree holds the models.
- `CAPTURE_ENGINE_CACHE_DIR`: optional absolute cache passed through to the
  runtime.
- Ollama must already be installed (`ollama.exe` on `PATH` or in the user
  install). The journey does not install system software. Cert starts its own
  `ollama serve`.

Tokens exist only in child environments and the browser's local storage. The
report, logs and Playwright output do not contain tokens, recognized text,
anchors, file names or questions. Every token the run creates is registered
for redaction before a child starts.

Children do not inherit ambient `CAPTURE_*`, `OLLAMA_*` or `CERT_PREP_*`
variables, or `GITHUB_PACKAGES_TOKEN`. `CAPTURE_ENGINE_CACHE_DIR` is the one
inherited exception. Explicit settings are applied after that filter.

## What each phase proves

1. Provision. Cert `/health` is ok. `/capture-runtime/ready` matches the
   pinned runtime version, API 2.0 and schema 2. A dedicated NVIDIA adapter is
   listed. Device preference stays `auto`. `text-recognition`,
   `speech-recognition` and the Ollama model install with consent. Once
   `text-recognition` is installed, the GPU `ocrCompute` preflight (which the
   runtime reports only then) names a dedicated or integrated adapter; that
   class is the reported value, and the designed class comes from the adapter
   list. A project is created.
2. PDF, then image, through the `/sources/capture` page file input. Every anchor is
   in the normalized raw text. The review is confirmed in the UI. `/result`
   reports engine `text-recognition` and device `directml`. The source is
   stored with chunks. Samples cover OCR only, until the review heading.
3. Recording through the `/sources` upload. The source-language select is
   set to `auto` before upload (the page default is `ja`). The source becomes
   `ready`, chunk text contains every anchor, `effective_transcription_model`
   is the speech model, and `transcription_device` is `cuda`.
4. Question generation on the stored PDF source with `hybrid_reasoning` and
   limit 3. The job succeeds, `generated_count` is greater than 0,
   `effective_provider` is `ollama`, and there is no fallback. `/llm/health`
   before generation checks that Cert owns the server. After generation,
   ownership is still `owned` and verification is `verified` on CUDA.

Designed devices: DirectML OCR uses the dedicated adapter when `adapters.json`
lists one, and the integrated adapter otherwise. `ocrCompute.adapterClass` is
only the reported value. The phase passes only when designed, reported and
observed agree. Speech is `cuda` on the dedicated NVIDIA GPU. Ollama preference
`auto` runs on the dedicated NVIDIA GPU (CUDA).

The observed device rests on evidence about the phase's worker process, taken
about every three seconds:

- engine time: at least 0.5 s on the 3D or compute engines of one adapter, or
  5 % utilization in two samples (Windows GPU engine counters);
- memory: at least 256 MiB of GPU memory held on one adapter (Windows GPU
  process memory counters, dedicated plus shared);
- the NVIDIA process list: nvidia-smi lists the worker. It names the NVIDIA
  adapter only when the adapter list has exactly one. nvidia-smi lists every
  process that holds a context on the NVIDIA GPU, so a listing alone proves no
  work: it confirms engine time or memory on that adapter, and without them it
  counts only when the NVIDIA GPU's own fast samples corroborate it. For the
  whole phase, `nvidia-smi --query-gpu=timestamp,utilization.gpu,memory.used
  -lms 250` writes one row every 250 ms to `nvidia-fast.csv` in the phase's
  sample directory; the loop starts before the first per-process sample, so
  its first row is the baseline, and it is stopped when the phase ends or
  fails. A listing counts when the GPU's used memory rose by at least 256 MiB
  over that first row, or its utilization stayed at 50 % or more for four
  consecutive rows (1 s). Without a GPU worker on the development machine,
  memory moved by up to 126 MiB, and single 250 ms rows reached 95 %
  utilization, so a single row's utilization proves nothing; a loaded OCR,
  speech or language model adds well over 1 GiB. A short OCR worker can load,
  recognize and exit between two per-process samples, which are about three
  seconds apart.

The first sample of a phase is its baseline: memory and listings in it are not
evidence. The worker is matched by its process (or, for a worker that started
between two reads, by its executable under the engine root). Evidence on two
adapters, or a process list that names another adapter than the engine time or
memory, fails the phase. `cpu` is observed only when the worker was seen in at
least two samples with CPU time and no GPU signal at all (no engine time, no
GPU memory, no listing). Anything else, including a worker seen once without
evidence, GPU activity below the thresholds, or a listing on a machine with
several NVIDIA adapters, is `not observed` with its reason and does not pass.
Every sample must be readable: a sample in which the GPU counters or the
nvidia-smi process list fail, or an owned process keeps running without a
readable executable path, leaves the phase `not observed`; a worker that no
longer exists when it is checked is not such a process. The report lists the
evidence for each phase. Workers are unloaded between
phases (`CAPTURE_OCR_WORKER_IDLE_SECONDS=0` and
`CAPTURE_SPEECH_WORKER_IDLE_SECONDS=0`) so one engine uses the GPU at a time.
The device sampler stops if the phase has not written its stop file by the
longest phase budget plus a margin, and writes `timed-out` in the sample
directory.

## Text recognition benchmark

`cert-prep-e2e:benchmark-real-text-recognition` (`text-recognition-benchmark.mts`) starts the
same runtime and backend without the Angular app, Ollama or the journey's
inputs. It prints its own ten-page PDF of invented Japanese, Traditional
Chinese and English lines, uploads it through `/projects/{id}/capture-reviews`
and takes the page times from the capture's page checkpoints. The round fails
when the checkpoints do not show the page count and then every page once, in
order. An event that only repeats a page count is not a page time.

- One warm-up capture is discarded. Each of the three rounds (`--rounds`) starts
  a runtime and reads the document twice: cold, with the models to load, and
  warm, with the worker still loaded as in the product
  (`CAPTURE_OCR_WORKER_IDLE_SECONDS=120`). The record gives median, minimum and
  maximum.
- Model ready is the cold first page minus the warm first page, both counted
  from the event that reports the page count. Cleanup is the time from stopping
  the runtime to the end of its last process; a process that does not end fails
  the run. Memory is the largest sampled
  working set, and the worker's GPU memory from the Windows counters; samples
  are about 3 seconds apart, so a short peak can be missed.
- The runtime has no setting for the OCR device: it takes a usable dedicated
  GPU, then an integrated one, then the CPU. `--expect` names the device the
  numbers are for. The run fails when the runtime reports, or the samples
  show, another device. The integrated GPU of a machine with both is measured
  while the dedicated one is disabled in Windows; the adapter list read from
  the registry can then still name it, so the benchmark does not derive the
  expected device from that list.
- `--runtime-command` (a JSON array) starts another program in place of the
  staged runtime with the same arguments. The record then says
  `runtime: substitute` and has its own file name.
- `--root` keeps the staged runtime and the installed engine. The record
  `text-recognition-<device>.json` there is the last valid run. A run on another
  device, or one that failed or left a process, writes
  `text-recognition-<device>.failed.json` with the reasons instead and exits 1.
  Neither file has recognized text, a token, a path or a host name.
- Ctrl+C and Ctrl+Break end the runtime, the backend and the device sampler
  before the benchmark exits. Ending only its process by force, which is also
  what Windows does for SIGTERM, leaves them running; end the process tree.

## Decisions

- The orchestrator is `apps/cert-prep-e2e/src/real-engines/run.mts`, run with
  Node's type stripping. The typechecked journey does not import `.mts`; it
  calls `devices.mts` as a CLI. Nothing is imported from `tmp/`.
- The backend serve command hardcodes `--port 8765`. The orchestrator appends
  `--args=--port=<free>` and expects uvicorn to keep the later port. The
  Angular dev server is bound to `127.0.0.1` on its own free port.
- `CAPTURE_ALLOWED_ORIGINS` is empty, matching the existing consumer smoke.
  `CAPTURE_EXTRACTION_PROVIDER=runtime` and `CAPTURE_SPEECH_PREFER_GPU=true`
  are set so extraction stays on the runtime and CUDA is attempted.
- Install and Capture job timeouts are 3600 seconds, and the Ollama request
  timeout is 900 seconds, above the code defaults, because the first model
  load can exceed those defaults.
- `NX_DAEMON=false` so this run does not leave a shared Nx daemon. Child
  `TEMP` and `TMP` point at the run tree. The smoke does not use the desktop
  canonical temp import, because that import deletes its temp directory on
  exit. The unit test does use it.
- Playwright traces, video and screenshots are off. The run tree is kept and
  marked with `kept-run-tree.json`. Cleanup kills a child only while Node
  still records it as running and the live process creation time matches the
  time recorded at spawn. The descendant walk keeps a process only when its
  creation time is after its parent's, so a recycled PID is not killed.
  Cleanup then checks that the runtime, backend, frontend and Ollama ports
  no longer accept a connection.
- `taskkill`, `where.exe`, the owned-process and worker-exit scripts,
  `nvidia-smi -L`, the adapter list and the devices verdict each run with a
  15 or 30 second timeout. A timeout fails that command with a clear message.

## Rejected alternatives

- Importing Capture's journey or sampler from `tmp/`: those files are a
  reference, not a Cert dependency.
- Installing Ollama, the GPU runtime or other system software from this
  target.
- Registering the journey as `e2e`, `test` or a `ci:local` step.
- Treating a phase with no busy samples as a pass.
- Judging a worker seen in a single sample as `cpu`: a short OCR image finishes
  between samples, and its GPU work can be tens of milliseconds.
- Accepting the device the runtime reports as the observed device: it is the
  reported value, and the phase compares it with the observation.
- Counting an nvidia-smi listing alone as GPU work: nvidia-smi lists every
  process with a context on the NVIDIA GPU, including one that then computes
  on the CPU.
- Requiring `/llm/health` verification `verified` before question generation.
  Verification stays `pending` until a runner has loaded a model.

## Acceptance criteria

- Missing inputs, a missing Ollama install, a runtime pin mismatch or an
  empty adapter list fails before engines are used, or with a failed report
  once the run tree exists.
- Each of provision, PDF OCR, image OCR, speech and question generation is
  recorded with duration, and OCR and speech also record anchor counts
  (found / expected). Device phases record designed, reported, observed and
  the evidence for the observed device.
- The run passes only when every phase passes, Playwright exits 0, and every
  cleanup check passes.
- The report and Playwright output contain no recognized text, anchors, file
  names, questions or tokens.
- The kept run path is the only line printed on success.

## Test plan

- `cert-prep-e2e:real-engines-unit-test` for LUID formatting, adapter class,
  the designed OCR adapter, sample parsing, the verdict, the creation-time
  check that allows a kill, the child-environment filter, anchor
  normalization, redaction, the backend port argument and the kept-run marker,
  and for the benchmark's page times, memory peaks, summary, device check, the
  runtime that does not stop and the record of a failed run.
- `cert-prep-e2e:smoke-real-engines-dev-server` when the short root, the three
  fixtures and their anchor files are available, on a Windows machine with a
  dedicated NVIDIA GPU and Ollama already installed.

## Non-goals

- No Tauri window, launcher-crate sidecar, WebView2 check, installer-content
  check, or packaged-app exit cleanup. Those stay on the desktop acceptance
  and package QA targets.
- No change to Capture, the published runtime, or `pnpm ci:local`.
- No claim that a unit-test pass is a real-engine pass.
