/**
 * Turns the invented content into the blocks of a printed paper. The printer
 * puts the blocks on pages, and only then is it known on which page a question
 * stands.
 */
import type { TruthPassage, TruthQuestion } from './truth.mts';

export interface Block {
  readonly html: string;
  /** Index of the question that begins here. */
  readonly question?: number;
  readonly passage?: string;
  readonly startsPage?: boolean;
  readonly staysWithNext?: boolean;
}

type PaperQuestion = Omit<TruthQuestion, 'file' | 'page'>;
type PaperPassage = Omit<TruthPassage, 'file' | 'pages'>;

export interface Paper {
  readonly language: string;
  readonly htmlLang: string;
  readonly columns: 1 | 2;
  /** `#` stands for the page number. */
  readonly head: string;
  readonly foot: string;
  readonly blocks: readonly Block[];
  readonly questions: readonly PaperQuestion[];
  readonly passages: readonly PaperPassage[];
}

interface ContentQuestion {
  readonly number: number;
  readonly stem: string;
  readonly choices: readonly string[];
  /** The right choices, counted from 1. */
  readonly answer: readonly number[];
  readonly exhibit?: string;
}

export interface SectionsContent {
  readonly title: string;
  readonly sections: readonly {
    readonly title?: string;
    readonly instruction?: string;
    readonly passage?: string | null;
    readonly questions: readonly ContentQuestion[];
  }[];
}

export interface PagesContent {
  readonly title: string;
  readonly pages: readonly {
    readonly heading: string;
    readonly text?: string;
    readonly paragraphs?: readonly string[];
    readonly questions?: readonly ContentQuestion[];
  }[];
}

function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function widthInCharacters(text: string): number {
  return [...text].reduce((sum, char) => sum + ((char.codePointAt(0) ?? 0) < 256 ? 0.55 : 1), 0);
}

/** How many choices stand on a line of `lineWidth` full-width characters. */
export function choiceColumns(choices: readonly string[], lineWidth: number): 1 | 2 | 4 {
  const longest = Math.max(...choices.map(widthInCharacters));
  if (choices.length === 4 && longest * 4 + 12 <= lineWidth) return 4;
  return longest * 2 + 8 <= lineWidth ? 2 : 1;
}

function choiceList(choices: readonly string[], mark: (index: number) => string, lineWidth: number): string {
  const items = choices.map((choice, index) => `<li><span class="mark">${mark(index)}</span><span>${escapeHtml(choice)}</span></li>`);
  return `<ul class="choices of-${choiceColumns(choices, lineWidth)}">${items.join('')}</ul>`;
}

const letter = (index: number): string => 'ABCDEF'[index] ?? '';

interface Place {
  readonly section: string;
  readonly group: string | null;
  readonly passageId: string | null;
}

class PaperBuilder {
  readonly blocks: Block[] = [];
  readonly questions: PaperQuestion[] = [];
  readonly passages: PaperPassage[] = [];
  private readonly answersPrinted: boolean;

  constructor(answersPrinted: boolean) {
    this.answersPrinted = answersPrinted;
  }

  add(html: string, options: Omit<Block, 'html'> = {}): void {
    this.blocks.push({ html, ...options });
  }

  question(source: ContentQuestion, place: Place, html: string): void {
    this.add(`<div class="question">${html}</div>`, { question: this.questions.length });
    this.questions.push({
      section: place.section,
      number: source.number,
      group: place.group,
      passageId: place.passageId,
      stem: source.stem,
      choices: source.choices,
      answers: source.answer,
      answerPrinted: this.answersPrinted,
    });
  }

  paper(rest: Pick<Paper, 'language' | 'htmlLang' | 'columns' | 'head' | 'foot'>): Paper {
    return { ...rest, blocks: this.blocks, questions: this.questions, passages: this.passages };
  }
}

/** The certification paper: two columns, letters, and numbers that begin again in every section. */
export function certificationPaper(content: SectionsContent): Paper {
  const builder = new PaperBuilder(false);
  builder.add(`<h1>${escapeHtml(content.title)}</h1>`);
  content.sections.forEach((section, index) => {
    builder.add(`<h2>${escapeHtml(section.title ?? '')}</h2>`, { staysWithNext: true });
    for (const question of section.questions) {
      const passageId = question.exhibit ? `${index + 1}-${question.number}` : null;
      if (passageId && question.exhibit) builder.passages.push({ id: passageId, text: question.exhibit });
      const exhibit = question.exhibit ? `<pre class="exhibit">${escapeHtml(question.exhibit)}</pre>` : '';
      const choices = choiceList(question.choices, (choice) => `${letter(choice)}.`, 0);
      const place = { section: String(index + 1), group: null, passageId };
      builder.question(question, place, `<p class="stem"><b>${question.number}.</b> ${escapeHtml(question.stem)}</p>${exhibit}${choices}`);
    }
  });
  return builder.paper({ language: 'en', htmlLang: 'en', columns: 2, head: content.title, foot: 'Page #' });
}

/** The English paper of a school in Taiwan: Chinese instructions over English questions. */
export function englishPaper(content: SectionsContent): Paper {
  const builder = new PaperBuilder(false);
  builder.add(`<h1>${escapeHtml(content.title)}</h1><p class="fields-line">班級：＿＿＿＿ 座號：＿＿＿＿ 姓名：＿＿＿＿＿＿</p>`);
  content.sections.forEach((section, index) => {
    builder.add(`<p class="instruction">${escapeHtml(section.instruction ?? '')}</p>`, { staysWithNext: true });
    const passageId = section.passage ? String(index + 1) : null;
    if (passageId) headedText(builder, passageId, (section.passage ?? '').split('\n').filter(Boolean));
    for (const question of section.questions) {
      const place = { section: String(index + 1), group: null, passageId };
      const choices = choiceList(question.choices, (choice) => `(${letter(choice)})`, 40);
      builder.question(question, place, `<p class="stem">${question.number}. ${escapeHtml(question.stem)}</p>${choices}`);
    }
  });
  return builder.paper({ language: 'mixed', htmlLang: 'zh-Hant', columns: 1, head: content.title, foot: '第 # 頁' });
}

function headedText(builder: PaperBuilder, passageId: string | null, paragraphs: readonly string[]): void {
  for (const paragraph of paragraphs) builder.add(`<p class="passage">${escapeHtml(paragraph)}</p>`, passageId ? { passage: passageId } : {});
  if (passageId) builder.passages.push({ id: passageId, text: paragraphs.join('\n') });
}

function answerTable(questions: readonly ContentQuestion[]): string {
  const numbers = questions.map((question) => `<th>${question.number}</th>`).join('');
  const answers = questions.map((question) => `<td>${question.answer.join('、')}</td>`).join('');
  return `<h2>解答</h2><table class="key"><tr>${numbers}</tr><tr>${answers}</tr></table>`;
}

/** Pages with a heading, some text and perhaps questions, and the answers on a last page when they are to be printed. */
export function headedPages(content: PagesContent, answersOnLastPage = false): Paper {
  const builder = new PaperBuilder(answersOnLastPage);
  content.pages.forEach((page, index) => {
    builder.add(`<h2>${escapeHtml(page.heading)}</h2>`, { startsPage: index > 0, staysWithNext: true });
    const paragraphs = page.paragraphs ?? (page.text ? [page.text] : []);
    const passageId = page.questions?.length && paragraphs.length > 0 ? String(index + 1) : null;
    headedText(builder, passageId, paragraphs);
    for (const question of page.questions ?? []) {
      const choices = choiceList(question.choices, (choice) => `(${choice + 1})`, 40);
      builder.question(question, { section: '', group: null, passageId }, `<p class="stem">${question.number}. ${escapeHtml(question.stem)}</p>${choices}`);
    }
  });
  if (answersOnLastPage) builder.add(answerTable(content.pages.flatMap((page) => page.questions ?? [])), { startsPage: true });
  return builder.paper({ language: 'zh-Hant', htmlLang: 'zh-Hant', columns: 1, head: content.title, foot: '#' });
}
