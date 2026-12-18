import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  findingsIn,
  formatAnnotation,
  formatFinding,
  parseReportArgs,
  runTextOnlyTestReport,
} from './text-only-test-report.mts';

/** Keep the scanned tokens out of this file so the report does not flag its own fixtures. */
function source(body: string): string {
  return body
    .replaceAll('READ(', 'readFileSync(')
    .replaceAll('MATCH(', 'assert.match(')
    .replaceAll('PARSE ', 'parse(')
    .replaceAll('JSON_PARSE(', 'JSON.parse(')
    .replaceAll('READ_TEXT(', 'read_text(')
    .replaceAll('RE_SEARCH(', 're.search(');
}

test('a raw regex over a read workflow is reported', () => {
  const fixture = source(
    [
      "const workflow = READ('release.yml', 'utf8');",
      'MATCH(workflow, /jobs:/u);',
    ].join('\n'),
  );
  const findings = findingsIn(fixture, 'sample.test.ts');
  assert.deepEqual(findings, [{ path: 'sample.test.ts', line: 1, file: 'release.yml' }]);
  assert.equal(
    formatFinding(findings[0]),
    'sample.test.ts:1: reads release.yml and matches its raw text',
  );
  assert.equal(
    formatAnnotation(findings[0]),
    '::warning file=sample.test.ts,line=1::reads release.yml and matches its raw text',
  );
});

test('the same read followed by parse( is not reported', () => {
  const fixture = source(
    [
      "const workflow = READ('release.yml', 'utf8');",
      'const doc = PARSE workflow);',
      'MATCH(workflow, /jobs:/u);',
      'assert.equal(doc.jobs.build, true);',
    ].join('\n'),
  );
  assert.deepEqual(findingsIn(fixture, 'sample.test.ts'), []);
});

test('JSON read with JSON.parse is not reported', () => {
  const fixture = source(
    [
      "const pkg = READ('package.json', 'utf8');",
      'const data = JSON_PARSE(pkg);',
      'assert.ok(pkg.includes("name"));',
      "assert.equal(data.name, 'cert');",
    ].join('\n'),
  );
  assert.deepEqual(findingsIn(fixture, 'sample.test.ts'), []);
});

test('a text-contract comment on the line before the read suppresses the finding', () => {
  const fixture = source(
    [
      '// text-contract: generated artifact bytes are the contract',
      "const body = READ('NOTICE.md', 'utf8');",
      'MATCH(body, /Copyright/u);',
    ].join('\n'),
  );
  assert.deepEqual(findingsIn(fixture, 'sample.test.ts'), []);
});

test('a text-contract comment above a multi-line read suppresses the finding', () => {
  const fixture = source(
    [
      '// text-contract: generated artifact bytes are the contract',
      'const body =',
      "  READ('NOTICE.md', 'utf8');",
      'MATCH(body, /Copyright/u);',
    ].join('\n'),
  );
  assert.deepEqual(findingsIn(fixture, 'sample.test.ts'), []);
});

test('Python read_text followed by re.search is reported', () => {
  const fixture = source(
    [
      "text = Path('tools/release/clean-install.ps1').READ_TEXT()",
      "assert RE_SEARCH(r'setup', text)",
    ].join('\n'),
  );
  assert.deepEqual(findingsIn(fixture, 'tools/release/test_clean_install.py'), [
    {
      path: 'tools/release/test_clean_install.py',
      line: 1,
      file: 'tools/release/clean-install.ps1',
    },
  ]);
});

test('findings do not fail the report and bad arguments do', () => {
  const root = mkdtempSync(join(tmpdir(), 'text-only-report-'));
  try {
    writeFileSync(
      join(root, 'raw.test.ts'),
      source(
        [
          "const workflow = READ('release.yml', 'utf8');",
          'MATCH(workflow, /jobs:/u);',
        ].join('\n'),
      ),
    );
    const lines: string[] = [];
    assert.equal(
      runTextOnlyTestReport(root, ['--all'], { GITHUB_ACTIONS: 'true' }, (line) => lines.push(line)),
      0,
    );
    assert.ok(lines.includes('raw.test.ts:1: reads release.yml and matches its raw text'));
    assert.ok(lines.includes('::warning file=raw.test.ts,line=1::reads release.yml and matches its raw text'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  assert.throws(() => parseReportArgs(['--nope']), /Unknown argument: --nope/);
  assert.throws(() => parseReportArgs(['--base']), /--base requires a git ref/);
  assert.deepEqual(parseReportArgs(['--', '--all']), parseReportArgs(['--all']));
  assert.throws(() => parseReportArgs(['--', '--nope']), /Unknown argument: --nope/);
});

test('a nested test_*.py change is scanned', () => {
  const root = mkdtempSync(join(tmpdir(), 'text-only-report-'));
  try {
    writeFileSync(join(root, 'README.md'), 'base\n');
    const git = (args: readonly string[]): void => {
      const result = spawnSync('git', [...args], {
        cwd: root,
        encoding: 'utf8',
        env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1' },
      });
      assert.equal(result.status, 0, result.stderr || result.stdout);
    };
    git(['init', '-b', 'base']);
    git(['add', 'README.md']);
    git([
      '-c',
      'user.email=text-only@example.com',
      '-c',
      'user.name=text-only',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '-m',
      'base',
    ]);
    mkdirSync(join(root, 'tools', 'release'), { recursive: true });
    writeFileSync(
      join(root, 'tools', 'release', 'test_sample.py'),
      source(
        [
          "text = Path('tools/release/clean-install.ps1').READ_TEXT()",
          "assert RE_SEARCH(r'setup', text)",
        ].join('\n'),
      ),
    );
    const lines: string[] = [];
    assert.equal(
      runTextOnlyTestReport(root, ['--', '--base', 'base'], {}, (line) => lines.push(line)),
      0,
    );
    assert.ok(lines.some((line) => line.includes('tools/release/test_sample.py')));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
