import assert from 'node:assert/strict';
import test from 'node:test';

import {
  frozenInstalls,
  parseWorkflow,
  requireJob,
  type ShellCommand,
} from '../workflow-structure.mts';

function commandsFrom(run: string): readonly ShellCommand[] {
  const indented = run
    .split('\n')
    .map((line) => `          ${line}`)
    .join('\n');
  const parsed = parseWorkflow(`jobs:\n  check:\n    steps:\n      - run: |\n${indented}\n`);
  const commands = requireJob(parsed, 'check').steps[0]?.commands;
  assert.ok(commands);
  return commands;
}

test('comment lines do not swallow the next command', () => {
  assert.deepEqual(
    commandsFrom('# uses `foo`\necho kept').map((command) => command.text),
    ['echo kept'],
  );
  assert.deepEqual(
    commandsFrom('# comment \\\necho kept').map((command) => command.text),
    ['echo kept'],
  );
  assert.equal(commandsFrom('echo foo \\\nbar')[0]?.text, 'echo foo bar');
  assert.deepEqual(commandsFrom('node tool `\n  --flag value')[0]?.tokens, [
    'node',
    'tool',
    '--flag',
    'value',
  ]);
  const hidden = parseWorkflow(
    'jobs:\n  build:\n    steps:\n      - run: |\n          # comment \\\n          pnpm install --frozen-lockfile\n',
  );
  assert.equal(frozenInstalls(hidden).length, 1);
});

test('a hash starts a comment only at the beginning of a word', () => {
  assert.deepEqual(commandsFrom('echo foo # bar').map((command) => command.text), ['echo foo']);
  assert.equal(commandsFrom('test "${#arr[@]}" -eq 1')[0]?.tokens.includes('${#arr[@]}'), true);
  assert.equal(
    commandsFrom('curl http://example.com/a#frag')[0]?.tokens[1],
    'http://example.com/a#frag',
  );
  assert.deepEqual(commandsFrom('echo "a#b" # c')[0]?.tokens, ['echo', 'a#b']);
  const kept = parseWorkflow(
    'jobs:\n  build:\n    steps:\n      - run: curl http://example.com/a#frag && pnpm install --frozen-lockfile\n',
  );
  assert.equal(frozenInstalls(kept).length, 1);
});

test('separators split outside quotes and stay intact inside quotes, substitutions, and case', () => {
  assert.deepEqual(
    commandsFrom('echo a; echo b || echo c | grep d && echo e').map((command) => command.text),
    ['echo a', 'echo b', 'echo c', 'grep d', 'echo e'],
  );
  assert.equal(commandsFrom('echo "a; b || c | d && e"')[0]?.tokens[1], 'a; b || c | d && e');
  const substituted = commandsFrom(
    `manifest="$(node -e "readFile('promotion-input/promotion-evidence.json','utf8'); if(!ok) throw new Error('x');")" && echo after`,
  );
  assert.equal(substituted.length, 2);
  assert.equal(substituted[0]?.text.includes('promotion-input/promotion-evidence.json'), true);
  assert.equal(substituted[1]?.text, 'echo after');
  const quotedOr = commandsFrom(
    `node -e "if(r.workflowName!=='Release Runtime Candidate'||r.headSha!=='abc') throw new Error('no')"`,
  );
  assert.equal(quotedOr.length, 1);
  assert.match(quotedOr[0]?.text ?? '', /Release Runtime Candidate'\|\|r\.headSha/u);
  const pipeline = commandsFrom('value=(Get-Content file -Raw | ConvertFrom-Json)');
  assert.equal(pipeline.length, 1);
  assert.match(pipeline[0]?.text ?? '', /Get-Content file -Raw \| ConvertFrom-Json/u);
  const cases = commandsFrom(`case "$x" in
  identical:identical|identical:ahead) ;;
  *) echo no; exit 1 ;;
esac
echo after`);
  assert.equal(cases.length, 2);
  assert.match(cases[0]?.text ?? '', /identical:identical\|identical:ahead\) ;;/u);
  assert.match(cases[0]?.text ?? '', /echo no; exit 1 ;;/u);
  assert.equal(cases[1]?.text, 'echo after');
  const chained = parseWorkflow(
    'jobs:\n  build:\n    steps:\n      - run: echo ok; pnpm install --frozen-lockfile\n',
  );
  assert.deepEqual(frozenInstalls(chained)[0]?.command.tokens.slice(0, 3), [
    'pnpm',
    'install',
    '--frozen-lockfile',
  ]);
});

test('empty quoted arguments stay put and double-quoted escapes are literal', () => {
  const command = commandsFrom('tool --flag "" --next keep')[0];
  assert.ok(command);
  assert.deepEqual(command.tokens, ['tool', '--flag', '', '--next', 'keep']);
  assert.deepEqual(commandsFrom('echo "a\\"b"')[0]?.tokens, ['echo', 'a"b']);
  assert.equal(commandsFrom('echo "<<"')[0]?.tokens[1], '<<');
  assert.match(
    commandsFrom('name="Capture_$env:VERSION`_x64-setup.exe"')[0]?.text ?? '',
    /`_x64-setup/u,
  );
});

test('heredocs, |&, unquoted backticks, and an unclosed case are rejected', () => {
  assert.throws(() => commandsFrom('cat <<EOF\nhello'), /heredoc/u);
  assert.throws(() => commandsFrom('echo a |& grep b'), /\|&/u);
  assert.throws(() => commandsFrom('echo `date` next'), /backtick/u);
  assert.throws(() => commandsFrom('case x in\n  a) ;;'), /missing esac/u);
});
