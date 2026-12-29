# Cert Prep E2E levels

- `mocked-api/`: browser journeys against the checked-out application with
  a route-mocked API (`mocked-journeys.spec.ts`). The page of the sources at
  `/sources` uses the project question collection and named SSE events
  `question-jobs` and `question-generation`.
  `mocked-journey-screenshots.spec.ts` only writes full-page screenshots
  (`cert-prep-e2e:screenshots-mocked-journey`). It is not part of
  `e2e-mocked-api`, `pnpm ci:local`, or `ci.yml`.
- `../support/`: shared browser fixtures and route helpers; it is not a test
  suite by itself.
- `../real-engines/`: manual dev-server journey with the published Capture
  Runtime (`cert-prep-e2e:smoke-real-engines-dev-server`). It is not part of
  `pnpm ci:local`. The pure device checks are `cert-prep-e2e:real-engines-unit-test`.
- `../first-use/`: manual first use with files of known content, compared
  question by question (`cert-prep-e2e:compare-first-use`, see
  `.agents/SPECS/first-use-comparison.md`). Its pure parts are
  `cert-prep-e2e:first-use-unit-test`.
  `cert-prep-e2e:benchmark-real-text-recognition` measures text recognition per device.
