import { defineConfig } from '@playwright/test';
import baseConfig from './playwright.config';

// Same app and browsers as the mocked suite, limited to the screenshot spec.
// testIgnore is cleared after the spread because the base config excludes it.
export default defineConfig({
  ...baseConfig,
  testMatch: '**/mocked-journey-screenshots.spec.ts',
  testIgnore: [],
});
