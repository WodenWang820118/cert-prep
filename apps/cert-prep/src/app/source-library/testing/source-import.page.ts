import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { defer, finalize, type Observable, Subject } from 'rxjs';
import {
  CertPrepSseClient,
  LanguageStore,
  OperationStore,
} from '../../core/data';
import type {
  ChunkRead,
  Language,
  SourceOperationEvent,
  SourceRead,
} from '../../core/domain';
import { WorkspaceFacade } from '../../core/shell/workspace.facade';
import { appProject, secondAppProject } from '../../core/testing';
import { ProjectStore } from '../../projects/data';
import { SourceLibraryStore, SourceProcessingStore } from '../data';
import { SOURCE_LIBRARY_TEXTS, type SourceImportAction } from '../domain';
import { SourceImportPanelComponent } from '../feature';
import { SourceImageCropDialogComponent } from '../ui';

export const SOURCES = `/projects/${appProject.id}/sources`;
export const OPERATIONS = `/projects/${appProject.id}/source-operations`;

/** A stream of events that the app has asked for. */
export interface OpenedStream {
  readonly path: string;
  readonly events: Subject<SourceOperationEvent>;
  open: boolean;
}

/**
 * The import panel as the learner sees it, with the stores and the resources of
 * the app itself. A test answers the requests and sends the events, so it holds
 * for any division of the work among the stores.
 */
export class SourceImportPage {
  readonly streams: OpenedStream[] = [];
  private requests: TestRequest[] = [];
  private fixture!: ComponentFixture<SourceImportPanelComponent>;

  constructor() {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [SourceImportPanelComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: CertPrepSseClient,
          useValue: { streamJson: (path: string) => this.stream(path) },
        },
      ],
    });
    TestBed.inject(LanguageStore).choose('en');
    TestBed.inject(ProjectStore).projects.set([appProject, secondAppProject]);
  }

  /** Opens the first project; its latest source is read when it has one. */
  async open(...sources: SourceRead[]): Promise<void> {
    TestBed.inject(WorkspaceFacade).selectProject(appProject.id);
    this.fixture = TestBed.createComponent(SourceImportPanelComponent);
    this.fixture.autoDetectChanges();
    await this.answer('GET', SOURCES, { items: sources });
    if (sources.length > 0) {
      await this.answerSource(sources[0]);
    }
  }

  async selectProject(id: string): Promise<void> {
    TestBed.inject(WorkspaceFacade).selectProject(id);
    await this.settle();
  }

  /** Pages such as the practice ask for the list again when they open. */
  async readListAgain(): Promise<void> {
    TestBed.inject(SourceLibraryStore).loadLatestSource(appProject.id);
    await this.settle();
  }

  /** A file was checked on the capture page and has become a source. */
  async finishCapture(sourceId: string): Promise<void> {
    TestBed.inject(SourceProcessingStore).refreshSource(
      appProject.id,
      sourceId,
    );
    await this.readListAgain();
  }

  async speak(language: Language): Promise<void> {
    TestBed.inject(LanguageStore).choose(language);
    await this.settle();
  }

  async settle(): Promise<void> {
    for (let pass = 0; pass < 4; pass += 1) {
      TestBed.tick();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  // What the service is asked, and what it answers.

  /** The requests of this kind without an answer, the oldest first. */
  waiting(method: string, path: string): TestRequest[] {
    this.requests.push(
      ...TestBed.inject(HttpTestingController).match(() => true),
    );
    this.requests = this.requests.filter(({ cancelled }) => !cancelled);
    return this.requests.filter(
      (request) =>
        request.request.method === method && pathOf(request) === path,
    );
  }

  request(method: string, path: string): TestRequest {
    const [request] = this.waiting(method, path);
    if (request === undefined) {
      throw new Error(`Nothing waits for ${method} ${path}.`);
    }
    return request;
  }

  async reply(request: TestRequest, body: object): Promise<void> {
    this.requests = this.requests.filter((other) => other !== request);
    request.flush(body);
    await this.settle();
  }

  /** Without a status the service is not reached at all. */
  async refuse(
    request: TestRequest,
    status = 0,
    body: object | null = null,
  ): Promise<void> {
    this.requests = this.requests.filter((other) => other !== request);
    if (status === 0) {
      request.error(new ProgressEvent('error'));
    } else {
      request.flush(body, { status, statusText: 'Refused' });
    }
    await this.settle();
  }

  async answer(method: string, path: string, body: object): Promise<void> {
    await this.settle();
    await this.reply(this.request(method, path), body);
  }

  /** Answers whatever the app asks about a source: itself and its excerpts. */
  async answerSource(
    source: SourceRead,
    chunks: readonly ChunkRead[] = [],
  ): Promise<void> {
    await this.settle();
    const path = `/projects/${source.project_id}/sources/${source.id}`;
    for (let round = 0; round < 3; round += 1) {
      for (const request of this.waiting('GET', path)) {
        await this.reply(request, source);
      }
      for (const request of this.waiting('GET', `${path}/chunks`)) {
        await this.reply(request, { items: chunks });
      }
    }
  }

  /** The files on their way to the service, the oldest first. */
  uploads(): TestRequest[] {
    return this.waiting('POST', SOURCES);
  }

  openStreams(): string[] {
    return this.streams.filter(({ open }) => open).map(({ path }) => path);
  }

  async send(
    event: SourceOperationEvent,
    stream = this.streams[this.streams.length - 1],
  ): Promise<void> {
    stream?.events.next(event);
    await this.settle();
  }

  // What the learner does.

  async choose(...files: File[]): Promise<void> {
    const input = this.element('#sourceFiles') as HTMLInputElement;
    Object.defineProperty(input, 'files', { configurable: true, value: files });
    input.dispatchEvent(new Event('change'));
    await this.settle();
  }

  async chooseAndUpload(...names: string[]): Promise<void> {
    await this.choose(...names.map((name) => file(name)));
    await this.press('Upload files');
  }

  async press(label: string, within: ParentNode = this.root): Promise<void> {
    const button = this.button(label, within);
    if (button === undefined) {
      throw new Error(`There is no button "${label}".`);
    }
    button.click();
    await this.settle();
  }

  async selectSource(id: string): Promise<void> {
    const select = this.element(
      'app-source-status select',
    ) as HTMLSelectElement;
    select.value = id;
    select.dispatchEvent(new Event('change'));
    await this.settle();
  }

  async selectLanguage(value: string): Promise<void> {
    const select = this.element(
      'app-source-upload-queue select',
    ) as HTMLSelectElement;
    select.value = value;
    select.dispatchEvent(new Event('change'));
    await this.settle();
  }

  async switchCropping(): Promise<void> {
    this.element('hlm-switch button').click();
    await this.settle();
  }

  /** The dialog draws on a canvas, which these tests do not have. */
  async decideOnImage(action: SourceImportAction): Promise<void> {
    this.fixture.debugElement
      .query(By.directive(SourceImageCropDialogComponent))
      .triggerEventHandler('action', action);
    await this.settle();
  }

  // What the learner sees.

  button(
    label: string,
    within: ParentNode = this.root,
  ): HTMLButtonElement | undefined {
    return Array.from(within.querySelectorAll('button')).find(
      (button) => textOf(button) === label,
    );
  }

  /** Each chosen file with the reason of a failure, and its state. */
  files(): string[] {
    return this.rows().map((row) =>
      [...row.querySelectorAll('p, [hlmBadge]')].map(textOf).join(' | '),
    );
  }

  row(filename: string): HTMLElement {
    const row = this.rows().find((candidate) =>
      textOf(candidate).includes(filename),
    );
    if (row === undefined) {
      throw new Error(`"${filename}" is not among the chosen files.`);
    }
    return row;
  }

  fileLabel(): string {
    return textOf(this.element('.workbench-file-name'));
  }

  croppedImage(): string | null {
    const dialog = document.querySelector('[role="dialog"]');
    return dialog === null ? null : textOf(dialog);
  }

  sources(): string[] {
    return Array.from(
      this.root.querySelectorAll('app-source-status option'),
    ).map(textOf);
  }

  activeSource(): string | null {
    const select = this.root.querySelector<HTMLSelectElement>(
      'app-source-status select',
    );
    return select === null ? null : select.value;
  }

  sourceStatus(): string {
    return textOf(this.element('#source-status-heading'));
  }

  excerpts(): string[] {
    return Array.from(this.root.querySelectorAll('article')).map(
      (article) =>
        article.querySelector('textarea')?.value ??
        textOf(article.querySelector('p')),
    );
  }

  /** What a command says when it failed; the panel shows the same text. */
  commandError(): string | null {
    return TestBed.inject(OperationStore).error();
  }

  element(selector: string): HTMLElement {
    const element = this.root.querySelector<HTMLElement>(selector);
    if (element === null) {
      throw new Error(`There is no ${selector}.`);
    }
    return element;
  }

  get root(): HTMLElement {
    return this.fixture.nativeElement;
  }

  private rows(): HTMLElement[] {
    const language = TestBed.inject(LanguageStore).language();
    const label = SOURCE_LIBRARY_TEXTS[language].uploadStatusList;
    return Array.from(
      this.root.querySelectorAll<HTMLElement>(`[aria-label="${label}"] > div`),
    );
  }

  private stream(path: string): Observable<SourceOperationEvent> {
    return defer(() => {
      const stream: OpenedStream = { path, events: new Subject(), open: true };
      this.streams.push(stream);
      return stream.events.pipe(finalize(() => (stream.open = false)));
    });
  }
}

export function file(name: string, type = 'application/pdf'): File {
  return new File([name], name, { type });
}

function textOf(element: Element | null): string {
  return element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
}

function pathOf({ request }: TestRequest): string {
  return new URL(request.url, 'http://cert-prep.test').pathname;
}
