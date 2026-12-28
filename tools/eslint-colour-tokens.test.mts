import assert from 'node:assert/strict';
import { test } from 'node:test';
import angular from 'angular-eslint';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { colourTokensOnly } from './eslint-colour-tokens.mts';

const CONFIG = [
  { files: ['**/*.ts'], languageOptions: { parser: tseslint.parser } },
  { files: ['**/*.html'], languageOptions: { parser: angular.templateParser } },
  ...colourTokensOnly,
] as unknown as Linter.Config[];

function findings(code: string, filename: string): number {
  const messages = new Linter().verify(code, CONFIG, { filename });
  const broken = messages.find((message) => message.fatal);
  assert.equal(broken, undefined, broken?.message);
  return messages.length;
}

const COLOURS: Readonly<Record<string, readonly string[]>> = {
  'page.html': [
    '<p class="bg-red-500"></p>',
    '<p class="!bg-red-500"></p>',
    '<p class="bg-red-500!"></p>',
    '<p class="hover:bg-red-500/50"></p>',
    '<p class="ring-offset-red-500"></p>',
    '<p class="ring-offset-white"></p>',
    '<p class="bg-[#fff]"></p>',
    '<p class="[color:#a1b2c3]"></p>',
    '<p class="bg-[color(display-p3_1_0_0)]"></p>',
    '<p style="color: #fff"></p>',
    '<p style="color: color(srgb 1 0 0)"></p>',
    '<p style="color: rgb(1 2 3)"></p>',
    '<svg><path fill="#fff" /></svg>',
    '<p [class.bg-red-500]="wrong"></p>',
    '<p [class]="wrong ? \'bg-red-500\' : null"></p>',
    '<p [class]="{ \'p-2\': right, \'bg-red-500\': wrong }"></p>',
    '<p [class]="`p-2 bg-red-500`"></p>',
    '<p [style.color]="\'#fff\'"></p>',
    '<p [style.border]="wrong ? \'1px solid #fff\' : null"></p>',
    '<p [style]="{ color: \'#fff\' }"></p>',
    '<svg><path [attr.fill]="\'#fff\'" /></svg>',
  ],
  'part.ts': [
    "const base = 'p-2 bg-red-500';",
    "const base = cva('p-2 !bg-red-500 ring-offset-white');",
    "const base = hlm('bg-red-500!', `bg-[#fff]`);",
    "const ink = '#fff';",
    "const chart = { color: '#fff', rule: 'color(display-p3 1 0 0)' };",
    "context.fillStyle = '#fff';",
    "element.style.border = '1px solid #fff';",
    "element.style.setProperty('--ink', '#fff');",
    'const ink = `rgb(${red} 0 0)`;',
    "const part = { styles: ['p { color: #fff }'] };",
    'const part = { styles: `p { color: #fff }` };',
    "const part = { host: { style: 'color: #fff' } };",
    'const part = { template: `<path fill="#fff" />` };',
  ],
};

const NO_COLOURS: Readonly<Record<string, readonly string[]>> = {
  'page.html': [
    '<a href="#feed">Feed</a>',
    '<a [href]="\'#feed\'">Feed</a>',
    '<a routerLink="/questions" fragment="fed">Feed</a>',
    '<p title="Issue #206">See #206 and (#206)</p>',
    '<p>{{ \'#206\' }}</p>',
    '<p [title]="\'Issue #206\'"></p>',
    '<svg><path fill="url(#fade)" /></svg>',
    '<p class="bg-primary ring-offset-background text-graded-wrong"></p>',
    '<p class="bg-[var(--color-primary)]" [class.bg-selected]="chosen"></p>',
    '<p style="color: var(--color-primary)"></p>',
    '<p title="Pick a color (any) or rgb"></p>',
  ],
  'part.ts': [
    "const title = 'Issue #206 is done';",
    "const title = 'Fixed in: #206';",
    "const href = '#feed';",
    "const element = document.querySelector('#feed');",
    "const text = 'Choose a color (or none)';",
    "const mix = 'color-mix(in srgb, var(--color-primary) 40%, transparent)';",
    "const base = cva('bg-primary ring-offset-2 text-sm');",
    'const part = { template: `<a href="#feed">#206</a>` };',
  ],
};

for (const [filename, samples] of Object.entries(COLOURS)) {
  for (const sample of samples) {
    test(`${filename} is refused: ${sample}`, () => {
      assert.notEqual(findings(sample, filename), 0);
    });
  }
}

for (const [filename, samples] of Object.entries(NO_COLOURS)) {
  for (const sample of samples) {
    test(`${filename} is accepted: ${sample}`, () => {
      assert.equal(findings(sample, filename), 0);
    });
  }
}
