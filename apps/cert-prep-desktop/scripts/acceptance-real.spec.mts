// Real OCR acceptance: the journeys closest to how a student uses Cert Prep.
// `nx run cert-prep-desktop:acceptance-real` (acceptance-real.mts) drives the
// packaged desktop app (CERT_PREP_ACCEPTANCE_EXE) over CDP with the published
// Capture Runtime and real OCR. Question generation uses the fake LLM
// (CERT_PREP_PACKAGE_SMOKE_LLM_PROVIDER=fake) so results are deterministic.
//
// 1. JPEG (packaged-image-upload-smoke): upload one scanned image, OCR it, and
//    check the source becomes ready with chunks and the expected text.
// 2. PDF (packaged-flow-smoke): consent to the Python runtime install, create a
//    project, upload the scanned PDF and OCR it, edit a question, do a Whole source session
//    and a Random draw (or the Markdown export), then restart the app and
//    verify the project and review state persisted.
//
// CERT_PREP_ACCEPTANCE_IMAGE / _PDF name the private fixtures and
// *_EXPECTATIONS the text each OCR result must contain; the fixtures are not
// tracked. Each journey uses its own temporary app-data directory, removed at
// the end. Only the privacy-free runtime screens are pixel baselines.
import { expect, test } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { removeAcceptanceAppDataDirectory } from './acceptance-app-data.mts';
import { sanitizeAcceptanceFixtureMetadata } from './acceptance-artifacts.mts';
import { createAcceptanceSmokeOptions } from './acceptance-real-options.mts';
import {
  PackagedImageUploadSmokeError,
  runPackagedImageUploadSmoke,
  type PackagedImageCleanupEvidence,
} from './packaged-image-upload-smoke/runner.mts';
import { runPackagedFlowSmoke } from './packaged-flow-smoke/runner.mts';
import {
  acceptancePrivacyMasks,
  packagedPythonVersionDetail,
} from './packaged-flow-smoke/runner-context.mts';

const VISUAL_BASELINE_NAMES = new Set([
  'runtime-python-missing',
  'python-install-consent',
  'python-runtime-ready',
]);

test('real Cert Prep packaged PDF and JPEG acceptance journeys pass', async () => {
  const {
    run,
    options,
    pdfOnly,
    imageOptions,
    fixtures,
    installedArtifact,
    runtimeProvenance,
    captureRuntimeMirror,
    appDataDirectories,
  } =
    await createAcceptanceSmokeOptions();
  let pdfMetrics: Awaited<ReturnType<typeof runPackagedFlowSmoke>> | undefined;
  let imageEvidence: Awaited<ReturnType<typeof runPackagedImageUploadSmoke>> | undefined;
  let failure: string | undefined;
  let imageFailure: string | undefined;
  let pdfFailure: string | undefined;
  let imageFailureCleanup: PackagedImageCleanupEvidence | undefined;
  let imageFailureCleanupVerified = false;
  try {
    if (!pdfOnly) {
      // Run the one-page JPEG journey before the long PDF/restart journey. Each
      // journey still has its own app-data directory and CDP port; keeping the
      // image cold start first avoids overlapping a fresh Capture Runtime
      // text-recognition worker with native OCR teardown from the previous
      // packaged app.
      if (!imageOptions || !fixtures.image) {
        throw new Error('JPEG acceptance options were unexpectedly absent.');
      }
      try {
        imageEvidence = await runPackagedImageUploadSmoke(imageOptions);
        expect(imageEvidence.status).toBe('completed');
        expect(imageEvidence.source.status).toBe('ready');
        expect(imageEvidence.source.chunks_count).toBeGreaterThan(0);
        expect(imageEvidence.ocrTruth?.status).toBe('passed');
      } catch (error) {
        imageFailure = error instanceof Error ? error.message : String(error);
        if (error instanceof PackagedImageUploadSmokeError) {
          imageFailureCleanup = error.cleanup;
          imageFailureCleanupVerified = error.cleanupVerified;
        }
        throw error;
      }
    }

    try {
      pdfMetrics = await runPackagedFlowSmoke({
        ...options,
        acceptanceFixture: fixtures.pdf,
        acceptanceVisualCheckpoint: async (page, name) => {
          // This checkpoint is intentionally taken while the OCR job is still
          // running. Its status badge and page counters are timing-dependent,
          // so a pixel baseline would turn a healthy parse into a flaky failure
          // whenever the worker advances between the screenshot and assertion.
          if (name === 'mid-parse-ui-still-usable') {
            await expect(page.locator('main')).toBeVisible();
            await expect(page.getByText('Step 01: Source files')).toBeVisible();
            await expect(page.getByRole('heading', { name: 'Questions', exact: true })).toBeVisible();
            return;
          }
          // Source and generated-content checkpoints remain masked run
          // artifacts and are validated by domain assertions below. Only the
          // private-data-free runtime shell is a checked-in pixel contract.
          if (!VISUAL_BASELINE_NAMES.has(name)) return;
          if (run.recordVideo) return;
          const pythonVersionDetail = packagedPythonVersionDetail(page);
          if (name === 'python-runtime-ready') {
            // The mask hides this line, so its wording is checked here.
            await expect(pythonVersionDetail).toBeVisible({ timeout: 30_000 });
          }
          await expect(page).toHaveScreenshot(`${name}.png`, {
            animations: 'disabled',
            fullPage: false,
            maskColor: '#ffffff',
            mask: [
              ...acceptancePrivacyMasks(page),
              // A Python update must not invalidate the baselines.
              pythonVersionDetail,
              page.locator('time'),
              page.locator('.dynamic-id'),
              page.locator('[data-testid="source-elapsed-time"]'),
              page.locator('[data-testid="source-progress-metrics"]'),
              page.locator('[data-testid="source-progress-bar"]'),
              // Practice sessions display a dynamic session ID in the
              // session-details rail.
              page.locator('aside.practice-session-rail dd').first(),
            ],
          });
        },
      });
      expect(pdfMetrics.status).toBe('completed');
      expect(pdfMetrics.errors).toEqual([]);
      if (!options.acceptanceOcrOnly) {
        expect(pdfMetrics.restart?.verified).toBe(true);
      }
      expect(pdfMetrics.ocr_truth?.status).toBe('passed');
    } catch (error) {
      pdfFailure = error instanceof Error ? error.message : String(error);
      throw error;
    }
  } catch (error) {
    failure = error instanceof Error ? error.message : String(error);
    throw error;
  } finally {
    const cleanupFailures: string[] = [];
    try {
      await captureRuntimeMirror?.close();
    } catch (error) {
      cleanupFailures.push(
        `Capture Runtime mirror cleanup failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    for (const appDataDirectory of appDataDirectories) {
      try {
        removeAcceptanceAppDataDirectory(
          resolve(import.meta.dirname, '../..', '..'),
          appDataDirectory,
        );
      } catch (error) {
        cleanupFailures.push(
          `Temporary app-data cleanup failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    if (cleanupFailures.length > 0 && !failure) {
      failure = cleanupFailures.join(' ');
    }
    await writeFile(
      join(run.artifactRoot, 'acceptance-sources.json'),
      `${JSON.stringify(
        sanitizeAcceptanceFixtureMetadata({
          schemaVersion: 1,
          runId: run.runId,
          status: failure ? 'failed' : 'completed',
          pdf: {
            fixture: {
              name: fixtures.pdf.name,
              sha256: fixtures.pdf.sha256,
            },
            status: pdfMetrics?.status ?? 'failed',
            truth: pdfMetrics?.ocr_semantic_evidence,
            errors:
              pdfMetrics?.errors ??
              [pdfFailure ?? (imageFailure ? 'PDF journey did not run.' : failure ?? 'PDF journey did not run.')],
            restartVerified: pdfMetrics?.restart?.verified === true,
          },
          ...(pdfOnly
            ? {}
            : {
                image: {
                  fixture: {
                    name: fixtures.image!.name,
                    sha256: fixtures.image!.sha256,
                  },
                  status: imageEvidence?.status ?? 'failed',
                  truth: imageEvidence?.ocrSemanticEvidence,
                  cleanupVerified:
                    imageEvidence?.cleanupVerified === true || imageFailureCleanupVerified,
                  cleanup: imageEvidence?.cleanup ?? imageFailureCleanup,
                  error: imageFailure,
                },
              }),
          runtime: {
            installed: installedArtifact,
            candidate: runtimeProvenance,
          },
          cleanupErrors: cleanupFailures,
        }),
        null,
        2,
      )}\n`,
      'utf8',
    );
  }
});
