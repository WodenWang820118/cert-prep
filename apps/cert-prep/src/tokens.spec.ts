import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const TEXT_CONTRAST = 4.5;
const EDGE_CONTRAST = 3;

/** Text colours, each with every background the app puts it on. */
const TEXT_ON = {
  foreground: [
    'background',
    'muted',
    'pressed',
    'selected',
    'attention-soft',
    'graded-right-soft',
    'graded-wrong-soft',
  ],
  'muted-foreground': ['background', 'muted', 'selected', 'attention-soft'],
  primary: ['background', 'muted', 'selected'],
  'primary-pressed': ['background', 'muted'],
  'primary-foreground': ['primary', 'primary-pressed'],
  attention: ['background', 'pressed', 'attention-soft'],
  'graded-right': ['graded-right-soft'],
  'graded-wrong': ['graded-wrong-soft'],
} as const;

/** What has to be seen without being read: edges, the focus ring, the bubbles of the answer sheet. */
const EDGE_ON = {
  input: ['background'],
  primary: ['background', 'muted', 'selected'],
  'answer-chosen': ['background', 'muted'],
  'graded-right': ['background', 'muted'],
  'graded-wrong': ['background', 'muted'],
} as const;

describe('colour tokens', () => {
  const colours = tokenColours();

  it.each(pairs(TEXT_ON))('%s can be read on %s', (text, background) => {
    expect(contrast(colours, text, background)).toBeGreaterThanOrEqual(
      TEXT_CONTRAST,
    );
  });

  it.each(pairs(EDGE_ON))('%s can be seen on %s', (edge, background) => {
    expect(contrast(colours, edge, background)).toBeGreaterThanOrEqual(
      EDGE_CONTRAST,
    );
  });
});

function pairs(
  table: Readonly<Record<string, readonly string[]>>,
): [string, string][] {
  return Object.entries(table).flatMap(([colour, backgrounds]) =>
    backgrounds.map((background): [string, string] => [colour, background]),
  );
}

function tokenColours(): ReadonlyMap<string, string> {
  const css = readFileSync(
    resolve(process.cwd(), 'apps/cert-prep/src/tokens.css'),
    'utf8',
  );
  return new Map(
    Array.from(
      css.matchAll(/--color-([a-z-]+): (#[0-9a-f]{6});/g),
      ([, name, value]) => [name, value],
    ),
  );
}

/** Contrast ratio of WCAG 2.2. */
function contrast(
  colours: ReadonlyMap<string, string>,
  first: string,
  second: string,
): number {
  const [darker, lighter] = [first, second]
    .map((name) => {
      const value = colours.get(name);
      if (value === undefined) throw new Error(`No colour token ${name}.`);
      return luminance(value);
    })
    .sort((left, right) => left - right);
  return (lighter + 0.05) / (darker + 0.05);
}

function luminance(hex: string): number {
  const [red, green, blue] = [1, 3, 5].map((start) => {
    const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}
