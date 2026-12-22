/**
 * The printed document the text recognition benchmark reads: invented Japanese,
 * Traditional Chinese and English lines, the same in every run. Each line is
 * different, so the number of lines found says how well a device read it.
 */
import { chromium } from '@playwright/test';

export const BENCHMARK_PAGES = 10;
const LINES_PER_PAGE = 24;

const places = ['青葉駅', '北町図書館', '港公園', '山手学校', '川辺市場', '中央病院', '南口広場', '緑橋'];
const goods = ['筆記本', '雨傘', '茶葉', '地圖', '鑰匙', '車票', '相機', '信封'];
const topics = ['network routing', 'access control', 'storage backup', 'audit logging', 'load balancing', 'key rotation', 'cost control', 'patch planning'];

function pick(values: readonly string[], index: number): string {
  return values[index % values.length] ?? '';
}

/** One page's lines. The page and line numbers make every line unique. */
export function benchmarkPageLines(page: number): readonly string[] {
  return Array.from({ length: LINES_PER_PAGE }, (_, index) => {
    const line = index + 1;
    const serial = page * 100 + line;
    const turn = page * 3 + Math.floor(index / 3);
    if (index % 3 === 0) return `${serial}番の列車は${pick(places, turn)}の前で${line}分ほど止まります。`;
    if (index % 3 === 1) return `第${serial}號包裹裡有${line}個${pick(goods, turn)},請在週五以前取回。`;
    return `Question ${serial}: Which option describes ${pick(topics, turn)} for site ${line}?`;
  });
}

export function benchmarkLines(): readonly string[] {
  return Array.from({ length: BENCHMARK_PAGES }, (_, index) => benchmarkPageLines(index + 1)).flat();
}

function benchmarkHtml(): string {
  const pages = Array.from({ length: BENCHMARK_PAGES }, (_, index) => {
    const lines = benchmarkPageLines(index + 1).map((line) => `<p>${line}</p>`);
    return `<section>${lines.join('')}</section>`;
  });
  return `<!doctype html><meta charset="utf-8"><style>
    body { margin: 0; font: 12pt "Yu Gothic", "Microsoft JhengHei", sans-serif; }
    section { break-after: page; }
    section:last-child { break-after: auto; }
    p { margin: 0 0 5.5mm; line-height: 1.2; white-space: nowrap; }
  </style>${pages.join('')}`;
}

export async function printBenchmarkDocument(): Promise<Buffer> {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(benchmarkHtml());
    return await page.pdf({ format: 'A4', margin: { top: '18mm', bottom: '18mm', left: '20mm', right: '20mm' } });
  } finally {
    await browser.close();
  }
}
