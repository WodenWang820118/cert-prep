/**
 * Writes the invented test files, each case in a folder of its own with the
 * truth beside it:
 *
 *   node apps/cert-prep-e2e/src/first-use/test-files.mts --out <folder> [--case <name>]...
 *
 * The files are never committed; the same content and seed make them again.
 * With `--photograph <folder with png>` it makes photos of a telephone from
 * pictures of pages instead, `<name>.jpg` of `<name>.png`; `--turned 4` lays
 * the fourth on its side.
 */
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { chromium, type Browser } from '@playwright/test';

import { grainPicture, pdfWithPassword } from './broken-files.mts';
import { certificationPaper, englishPaper, headedPages, type PagesContent, type Paper, type SectionsContent } from './papers.mts';
import { pdfOfPictures, photographPages, printAsScan, printWithTextLayer, withoutDates, type Printed } from './printer.mts';
import type { Truth } from './truth.mts';

/** Change it to get another skew and grain. */
const SEED = 224;

type FileContent = Buffer | string;

export interface TestCase {
  readonly files: ReadonlyMap<string, FileContent>;
  readonly truth: Truth;
}

async function content<T>(name: string): Promise<T> {
  return JSON.parse(await readFile(new URL(`./content/${name}.json`, import.meta.url), 'utf8')) as T;
}

/** Joins what the paper says with where the printer has put it. */
export function truthOf(name: string, paper: Paper, file: string, pages: Printed['pages']): Truth {
  const pageOf = (question: number): number | undefined => pages.find((page) => page.questions.includes(question))?.number;
  return {
    schemaVersion: 1,
    name,
    language: paper.language,
    files: [{ name: file, pages: pages.map(({ number, text }) => ({ number, text })) }],
    questions: paper.questions.map((question, index) => {
      const page = pageOf(index);
      if (page === undefined) throw new Error(`Question ${index + 1} of ${name} was not printed.`);
      return { ...question, file, page };
    }),
    passages: paper.passages.map((passage) => {
      const holding = pages.filter((page) => page.passages.includes(passage.id)).map((page) => page.number);
      // An exhibit stands inside its question.
      const asked = pageOf(paper.questions.findIndex((question) => question.passageId === passage.id));
      return { ...passage, file, pages: holding.length > 0 ? holding : [asked ?? 1] };
    }),
  };
}

function printedCase(name: string, paper: Paper, printed: Printed, file: string): TestCase {
  return { files: new Map([[file, printed.pdf]]), truth: truthOf(name, paper, file, printed.pages) };
}

/** A case whose files the app cannot use. */
function refusedCase(name: string, files: ReadonlyMap<string, FileContent>): TestCase {
  const listed = [...files.keys()].map((file) => ({ name: file, pages: [], mustBeRefused: true as const }));
  return { files, truth: { schemaVersion: 1, name, language: 'zh-Hant', files: listed, questions: [], passages: [] } };
}

async function shortPaper(browser: Browser): Promise<TestCase> {
  const paper = headedPages(await content<PagesContent>('short-paper'));
  return printedCase('short', paper, await printWithTextLayer(browser, paper), 'traffic-safety.pdf');
}

const CASES: Readonly<Record<string, (browser: Browser) => Promise<TestCase>>> = {
  short: shortPaper,
  'short-with-answers': async (browser) => {
    const paper = headedPages(await content<PagesContent>('short-paper'), true);
    return printedCase('short-with-answers', paper, await printWithTextLayer(browser, paper), 'traffic-safety-with-answers.pdf');
  },
  certification: async (browser) => {
    const paper = certificationPaper(await content<SectionsContent>('it-certification'));
    return printedCase('certification', paper, await printWithTextLayer(browser, paper), 'certification.pdf');
  },
  'english-paper': async (browser) => {
    const paper = englishPaper(await content<SectionsContent>('english-paper'));
    return printedCase('english-paper', paper, await printAsScan(browser, paper, SEED), 'english-paper.pdf');
  },
  'lecture-notes': async (browser) => {
    const paper = headedPages(await content<PagesContent>('lecture-notes'));
    return printedCase('lecture-notes', paper, await printWithTextLayer(browser, paper), 'lecture-notes.pdf');
  },
  password: async () => refusedCase('password', new Map([['with-password.pdf', pdfWithPassword('Question 1. Which light means stop?', 'secret')]])),
  blank: async (browser) => {
    const page = await browser.newPage();
    const pdf = await page.setContent('<!doctype html><title></title><style>div{break-after:page;height:1px}</style><div></div><div></div><div></div>').then(() => page.pdf({ format: 'A4' }));
    await page.close();
    return refusedCase('blank', new Map([['blank-pages.pdf', withoutDates(pdf)]]));
  },
  'not-a-pdf': async () => refusedCase('not-a-pdf', new Map([['notes.pdf', '這是一個文字檔，只是副檔名寫成 pdf。\n1. 看到紅燈時應該怎麼做？\n']])),
  duplicate: async (browser) => {
    const { files, truth } = await shortPaper(browser);
    const [[name, bytes] = ['', '']] = [...files];
    const copy = 'traffic-safety-copy.pdf';
    return {
      files: new Map([[name, bytes], [copy, bytes]]),
      truth: { ...truth, name: 'duplicate', files: [...truth.files, { name: copy, pages: truth.files[0]?.pages ?? [], sameAs: String(name) }] },
    };
  },
  // Above the 20 MiB the service accepts for a PDF.
  'too-large': async (browser) => refusedCase('too-large', new Map([['very-large.pdf', await pdfOfPictures(browser, [grainPicture(3000, 2700, SEED)], 'bmp')]])),
};

export const CASE_NAMES: readonly string[] = Object.keys(CASES);

/** Writes a case below `folder` and returns its folder and its truth. */
export async function writeCase(browser: Browser, folder: string, name: string): Promise<{ readonly directory: string; readonly truth: Truth }> {
  const make = CASES[name];
  if (!make) throw new Error(`There is no case ${name}. Cases: ${CASE_NAMES.join(', ')}.`);
  const { files, truth } = await make(browser);
  const directory = join(folder, name);
  await mkdir(directory, { recursive: true });
  for (const [file, bytes] of files) await writeFile(join(directory, file), bytes);
  await writeFile(join(directory, 'truth.json'), `${JSON.stringify(truth, null, 1)}\n`);
  return { directory, truth };
}

async function photograph(browser: Browser, from: string, to: string, turned: readonly number[]): Promise<void> {
  const names = (await readdir(from)).filter((name) => name.endsWith('.png')).toSorted();
  const photos = await photographPages(browser, await Promise.all(names.map((name) => readFile(join(from, name)))), SEED, turned);
  await mkdir(to, { recursive: true });
  for (const [index, name] of names.entries()) await writeFile(join(to, name.replace(/\.png$/u, '.jpg')), photos[index] ?? '');
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { out: { type: 'string' }, case: { type: 'string', multiple: true }, photograph: { type: 'string' }, turned: { type: 'string', multiple: true, default: [] } },
  });
  if (!values.out) throw new Error('--out names the folder for the files.');
  const browser = await chromium.launch();
  try {
    if (values.photograph) {
      await photograph(browser, values.photograph, values.out, values.turned.map(Number));
      return;
    }
    for (const name of values.case ?? CASE_NAMES) {
      const { truth } = await writeCase(browser, resolve(values.out), name);
      const pages = truth.files.reduce((sum, file) => sum + file.pages.length, 0);
      process.stdout.write(`${name}: ${truth.files.length} file(s), ${pages} page(s), ${truth.questions.length} questions, ${truth.passages.length} passages\n`);
    }
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href.toLowerCase() === import.meta.url.toLowerCase()) await main();
