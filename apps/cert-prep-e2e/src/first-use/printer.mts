/**
 * Prints a paper with headless Chromium: as a PDF with a text layer or as the
 * picture pages of a scanner. Pages of any paper become photos of a telephone. The same content and
 * seed give the same bytes with the same browser.
 */
import type { Browser, Page } from '@playwright/test';

import type { Paper } from './papers.mts';
import { seededRandom } from './seeded-random.mts';

/** A4 at 96 dpi. */
const SHEET = { width: 794, height: 1123 };
/** The scan has twice as many dots: 192 dpi. */
const SCAN_SCALE = 2;
const PHOTO = { width: 2400, height: 3200 };

export interface PrintedPage {
  readonly number: number;
  /** The text in reading order. */
  readonly text: string;
  readonly questions: readonly number[];
  readonly passages: readonly string[];
}

const FONTS: Readonly<Record<string, string>> = {
  'zh-Hant': '"Times New Roman", PMingLiU, "Microsoft JhengHei", serif',
  en: '"Times New Roman", serif',
};

function styles(paper: Paper): string {
  return `
    @page { size: A4; margin: 0; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: ${FONTS[paper.htmlLang] ?? 'serif'}; font-size: ${paper.columns === 2 ? 13 : 15}px; line-height: ${paper.htmlLang === 'en' ? 1.35 : 1.75}; color: #111; background: #fff; }
    .sheet { position: relative; width: ${SHEET.width}px; height: ${SHEET.height}px; padding: 76px 66px 84px; break-after: page; overflow: hidden; }
    .sheet:last-child { break-after: auto; }
    .head { position: absolute; top: 34px; right: 66px; font-size: 11px; }
    .foot { position: absolute; bottom: 36px; left: 0; right: 0; text-align: center; font-size: 12px; }
    .boxes { display: flex; gap: 32px; height: 100%; }
    .box-of-text { flex: 1 1 0; min-width: 0; height: 100%; }
    h1 { font-size: 1.4em; text-align: center; margin: 0 0 14px; }
    h2 { font-size: 1.15em; margin: 0 0 10px; }
    p { margin: 0; }
    .instruction { font-weight: bold; margin: 14px 0 16px; padding-left: 3.2em; text-indent: -3.2em; }
    .passage { text-indent: 1em; margin-bottom: 4px; }
    .question { margin: 0 0 18px; }
    .stem { margin-bottom: 4px; }
    .choices { list-style: none; margin: 0; padding: 0 0 0 ${paper.columns === 2 ? '1em' : '2.4em'}; display: grid; gap: 2px 14px; }
    .choices.of-2 { grid-template-columns: 1fr 1fr; }
    .choices.of-4 { grid-template-columns: repeat(4, 1fr); }
    .choices li { display: flex; gap: .8em; }
    .exhibit { font: 11px/1.35 Consolas, monospace; border: 1px solid #555; padding: 6px; margin: 4px 0; white-space: pre-wrap; }
    .fields-line { margin: 0 0 14px; }
    .key { border-collapse: collapse; line-height: 1.4; }
    .key caption { text-align: left; font-weight: bold; }
    .key th, .key td { border: 1px solid #111; padding: 2px 10px; font-weight: normal; text-align: center; }
  `;
}

function draft(paper: Paper): string {
  const blocks = paper.blocks.map((block, index) => `<div data-block="${index}">${block.html}</div>`);
  return `<!doctype html><html lang="${paper.htmlLang}"><meta charset="utf-8"><title></title><style>${styles(paper)}</style><body><div id="draft" style="display:none">${blocks.join('')}</div></body></html>`;
}

interface Layout {
  readonly columns: number;
  readonly head: string;
  readonly foot: string;
  readonly startsPage: readonly boolean[];
  readonly staysWithNext: readonly boolean[];
}

/** Runs in the browser: moves the blocks of the draft onto sheets and says which block is on which. */
function layOut(layout: Layout): { readonly text: string; readonly blocks: readonly number[] }[] {
  const waiting = [...document.querySelectorAll<HTMLElement>('#draft > [data-block]')];
  const sheets: { element: HTMLElement; boxes: HTMLElement[]; blocks: number[] }[] = [];
  let box = -1;
  const openSheet = (): void => {
    const element = document.createElement('section');
    element.className = 'sheet';
    const number = String(sheets.length + 1);
    const part = (name: string, text: string): HTMLElement => {
      const child = document.createElement('div');
      child.className = name;
      child.textContent = text.replace('#', number);
      return child;
    };
    const boxes = part('boxes', '');
    element.append(part('head', layout.head), boxes, part('foot', layout.foot));
    const columns = Array.from({ length: layout.columns }, () => part('box-of-text', ''));
    boxes.append(...columns);
    document.body.append(element);
    sheets.push({ element, boxes: columns, blocks: [] });
    box = 0;
  };
  openSheet();
  for (let index = 0; index < waiting.length; ) {
    let end = index;
    while (layout.staysWithNext[end] && end + 1 < waiting.length) end += 1;
    const unit = waiting.slice(index, end + 1);
    const current = (): HTMLElement => sheets.at(-1)?.boxes[box] as HTMLElement;
    if (layout.startsPage[index] && sheets.at(-1)?.blocks.length) openSheet();
    const fits = (): boolean => {
      current().append(...unit);
      return current().scrollHeight <= current().clientHeight;
    };
    while (!fits()) {
      if (current().children.length === unit.length) throw new Error(`Block ${index} is higher than a page.`);
      for (const element of unit) element.remove();
      if (box + 1 < layout.columns) box += 1;
      else openSheet();
    }
    sheets.at(-1)?.blocks.push(...unit.map((_, offset) => index + offset));
    index = end + 1;
  }
  document.querySelector('#draft')?.remove();
  return sheets.map(({ element, blocks }) => {
    return { text: element.innerText, blocks };
  });
}

async function openPaper(browser: Browser, paper: Paper): Promise<{ readonly page: Page; readonly pages: readonly PrintedPage[] }> {
  const page = await browser.newPage({ viewport: SHEET, deviceScaleFactor: SCAN_SCALE });
  await page.setContent(draft(paper));
  const sheets = await page.evaluate(layOut, {
    columns: paper.columns,
    head: paper.head,
    foot: paper.foot,
    startsPage: paper.blocks.map((block) => block.startsPage === true),
    staysWithNext: paper.blocks.map((block) => block.staysWithNext === true),
  });
  const pages = sheets.map(({ text, blocks }, index) => ({
    number: index + 1,
    text: text.trim(),
    questions: blocks.flatMap((block) => paper.blocks[block]?.question ?? []),
    passages: [...new Set(blocks.flatMap((block) => paper.blocks[block]?.passage ?? []))],
  }));
  return { page, pages };
}

/** Chromium writes the time into a PDF; without it the same paper has the same bytes. */
export function withoutDates(pdf: Buffer): Buffer {
  const text = pdf.toString('latin1').replaceAll(/\/(CreationDate|ModDate) \(D:\d{14}/gu, (_, name: string) => `/${name} (D:20260101000000`);
  return Buffer.from(text, 'latin1');
}

export interface Printed {
  readonly pdf: Buffer;
  readonly pages: readonly PrintedPage[];
}

export async function printWithTextLayer(browser: Browser, paper: Paper): Promise<Printed> {
  const { page, pages } = await openPaper(browser, paper);
  try {
    return { pdf: withoutDates(await page.pdf({ preferCSSPageSize: true, printBackground: true })), pages };
  } finally {
    await page.close();
  }
}

const dataUrl = (type: string, bytes: Buffer): string => `data:image/${type};base64,${bytes.toString('base64')}`;

function noise(seed: number, opacity: number): string {
  return `<svg style="position:absolute;inset:0;width:100%;height:100%;mix-blend-mode:multiply;opacity:${opacity}"><filter id="grain"><feTurbulence type="fractalNoise" baseFrequency="0.75" numOctaves="2" seed="${seed}"/><feColorMatrix type="saturate" values="0"/></filter><rect width="100%" height="100%" filter="url(#grain)"/></svg>`;
}

async function pictures(page: Page, count: number): Promise<readonly Buffer[]> {
  const shots: Buffer[] = [];
  for (let index = 0; index < count; index += 1) shots.push(await page.locator('.sheet').nth(index).screenshot());
  return shots;
}

/** The picture of a page as a flat scanner gives it: a little turned and moved, grey at an edge, with grain. */
function scanned(shot: Buffer, seed: number): string {
  const random = seededRandom(seed);
  const turn = (random() - 0.5) * 1.4;
  const x = (random() - 0.5) * 14;
  const y = (random() - 0.5) * 14;
  const edge = random() < 0.5 ? 'to right' : 'to left';
  return `<!doctype html><style>body{margin:0}</style><div style="position:relative;width:100vw;height:100vh;overflow:hidden;background:#f3f1ec">
    <img src="${dataUrl('png', shot)}" style="width:100%;height:100%;transform:translate(${x}px,${y}px) rotate(${turn}deg);filter:contrast(.9) brightness(1.02) blur(.5px);mix-blend-mode:multiply">
    <div style="position:absolute;inset:0;background:linear-gradient(${edge},rgba(0,0,0,.22),rgba(0,0,0,0) 4%)"></div>${noise(seed % 9973, 0.2)}</div>`;
}

async function shootHtml(browser: Browser, html: string, size: { readonly width: number; readonly height: number }, quality: number): Promise<Buffer> {
  const page = await browser.newPage({ viewport: size });
  try {
    await page.setContent(html);
    await page.waitForFunction(() => [...document.images].every((image) => image.complete && image.naturalWidth > 0));
    return await page.screenshot({ type: 'jpeg', quality });
  } finally {
    await page.close();
  }
}

export async function pdfOfPictures(browser: Browser, images: readonly Buffer[], type: 'jpeg' | 'bmp' = 'jpeg'): Promise<Buffer> {
  const page = await browser.newPage();
  try {
    const sheets = images.map((image) => `<img src="${dataUrl(type, image)}">`);
    await page.setContent(`<!doctype html><title></title><style>@page{size:A4;margin:0}body{margin:0}img{display:block;width:210mm;height:296.9mm;break-after:page}img:last-child{break-after:auto}</style>${sheets.join('')}`);
    await page.waitForFunction(() => [...document.images].every((image) => image.complete && image.naturalWidth > 0));
    return withoutDates(await page.pdf({ preferCSSPageSize: true, printBackground: true }));
  } finally {
    await page.close();
  }
}

export async function printAsScan(browser: Browser, paper: Paper, seed: number): Promise<Printed> {
  const { page, pages } = await openPaper(browser, paper);
  try {
    const size = { width: SHEET.width * SCAN_SCALE, height: SHEET.height * SCAN_SCALE };
    const images: Buffer[] = [];
    for (const [index, shot] of (await pictures(page, pages.length)).entries()) images.push(await shootHtml(browser, scanned(shot, seed + index * 101), size, 72));
    return { pdf: await pdfOfPictures(browser, images), pages };
  } finally {
    await page.close();
  }
}

/** A page on a desk, taken by hand: perspective, the shadow of the hand, uneven light. */
function photographed(shot: Buffer, seed: number): string {
  const random = seededRandom(seed);
  const between = (low: number, high: number): number => low + random() * (high - low);
  const side = random() < 0.5 ? -1 : 1;
  const transform = `perspective(5200px) rotateX(${between(5, 11)}deg) rotateY(${side * between(4, 9)}deg) rotateZ(${between(-2.2, 2.2)}deg)`;
  const shadow = `radial-gradient(ellipse ${between(45, 70)}% ${between(35, 55)}% at ${side > 0 ? 92 : 8}% ${between(70, 95)}%, rgba(20,16,10,.5), rgba(20,16,10,0))`;
  return `<!doctype html><style>body{margin:0}</style><div style="position:relative;width:100vw;height:100vh;overflow:hidden;background:linear-gradient(120deg,#8a6a4b,#6d5139)">
    <img src="${dataUrl('png', shot)}" style="position:absolute;left:7%;top:6%;width:86%;height:auto;transform:${transform};box-shadow:0 18px 60px rgba(0,0,0,.5);filter:brightness(.93) sepia(.08) blur(.6px)">
    <div style="position:absolute;inset:0;background:${shadow}"></div>
    <div style="position:absolute;inset:0;background:linear-gradient(${between(100, 170)}deg,rgba(255,244,220,.16),rgba(0,0,0,.2))"></div>${noise(seed % 9973, 0.16)}</div>`;
}

/** Photos of given pages (PNG). The pages of `turned`, counted from 1, lie on their side, as when the telephone did not notice. */
export async function photographPages(browser: Browser, pages: readonly Buffer[], seed: number, turned: readonly number[]): Promise<readonly Buffer[]> {
  const files: Buffer[] = [];
  for (const [index, shot] of pages.entries()) {
    const photo = await shootHtml(browser, photographed(shot, seed + index * 101), PHOTO, 82);
    if (!turned.includes(index + 1)) {
      files.push(photo);
      continue;
    }
    const lying = `<!doctype html><style>body{margin:0;overflow:hidden}img{position:absolute;left:${PHOTO.height}px;transform:rotate(90deg);transform-origin:0 0}</style><img src="${dataUrl('jpeg', photo)}">`;
    files.push(await shootHtml(browser, lying, { width: PHOTO.height, height: PHOTO.width }, 82));
  }
  return files;
}
