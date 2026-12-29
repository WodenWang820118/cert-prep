import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { WrongAnswersStore } from '../../practice/data';
import { ProjectStore } from '../../projects/data';
import { SourceLibraryStore } from '../../source-library/data';
import { CERT_PREP_API } from '../data';
import { CURRENT_LANGUAGE, type WrongAnswerRead } from '../domain';
import {
  appProject,
  appSource,
  provideCertPrepHttpResourceClientFake,
  secondAppSource,
} from '../testing';
import { TopBarComponent } from './top-bar.component';

const DUE = { question_id: 'due', is_due: true } as WrongAnswerRead;
const LATER = {
  question_id: 'later',
  is_due: false,
  next_review_on: '2026-12-31',
} as WrongAnswerRead;

describe('TopBarComponent', () => {
  const api = { listWrongAnswers: vi.fn() };
  let fixture: ComponentFixture<TopBarComponent>;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 29, 23, 50) });
    api.listWrongAnswers.mockReset();
    TestBed.configureTestingModule({
      imports: [TopBarComponent],
      providers: [
        { provide: CERT_PREP_API, useValue: api },
        provideCertPrepHttpResourceClientFake(api),
        provideRouter([]),
      ],
    });
    fixture = TestBed.createComponent(TopBarComponent);
    fixture.detectChanges();
  });

  afterEach(() => vi.useRealTimers());

  const links = () =>
    Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('nav a'));
  const words = () =>
    links().map((link) => link.textContent?.replace(/\s+/gu, ' ').trim());
  const nameOfMistakes = () => links()[2].getAttribute('aria-label');

  it('names the four destinations and counts the sources and what is due today', () => {
    expect(words()).toEqual(['Sources', 'Practice', 'Mistakes', 'Settings']);

    TestBed.inject(SourceLibraryStore).sources.set([appSource, secondAppSource]);
    TestBed.inject(WrongAnswersStore).wrongAnswers.set([DUE, LATER]);
    fixture.detectChanges();
    expect(words()).toEqual(['Sources 2', 'Practice', 'Mistakes 1', 'Settings']);
    expect(nameOfMistakes()).toBe('Mistakes, 1 to review today');
    TestBed.inject(CURRENT_LANGUAGE).set('zh-Hant');
    fixture.detectChanges();
    expect(nameOfMistakes()).toBe('錯題，今天要複習 1 題');
  });

  it('has no number, not even a zero, while no mistake is due', () => {
    TestBed.inject(WrongAnswersStore).wrongAnswers.set([LATER]);
    fixture.detectChanges();
    expect(words()[2]).toBe('Mistakes');
    expect(nameOfMistakes()).toBeNull();
  });

  it.each([
    ['has the focus', () => window.dispatchEvent(new Event('focus'))],
    ['is visible', () => document.dispatchEvent(new Event('visibilitychange'))],
  ])('asks again on another day once the window %s, and only then', (_, look) => {
    const projects = TestBed.inject(ProjectStore);
    projects.projects.set([appProject]);
    projects.select(appProject.id);
    api.listWrongAnswers.mockReturnValue(of({ items: [LATER] }));
    TestBed.inject(WrongAnswersStore).load(appProject.id);
    TestBed.tick();
    api.listWrongAnswers.mockReturnValue(of({ items: [DUE, LATER] }));

    look();
    TestBed.tick();
    expect(api.listWrongAnswers).toHaveBeenCalledTimes(1);

    vi.setSystemTime(new Date(2026, 11, 30, 0, 5));
    look();
    TestBed.tick();
    fixture.detectChanges();
    expect(words()[2]).toBe('Mistakes 1');

    look();
    TestBed.tick();
    expect(api.listWrongAnswers).toHaveBeenCalledTimes(2);
  });
});
