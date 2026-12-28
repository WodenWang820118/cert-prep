import { TestBed } from '@angular/core/testing';
import { CERT_PREP_API } from '../../../core/data';
import { appProject, buttonByText } from '../../../core/testing';
import { PracticeStore } from '../../data';
import { PracticePage } from './practice.page';

describe('PracticePage', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [PracticePage],
      providers: [{ provide: CERT_PREP_API, useValue: {} }],
    });
  });

  function render(): HTMLElement {
    const fixture = TestBed.createComponent(PracticePage);
    fixture.autoDetectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('starts with drawn questions and switches to a whole source and back', async () => {
    const page = render();
    expect(page.querySelector('h1')?.textContent).toBe('Random draw');
    expect(page.textContent).toContain('Select a project before starting practice.');
    expect(buttonByText(page, 'Random draw')?.getAttribute('aria-pressed')).toBe('true');

    buttonByText(page, 'Whole source')?.click();
    await vi.waitFor(() =>
      expect(page.querySelector('h1')?.textContent).toBe('Whole source'),
    );
    expect(page.querySelectorAll('app-practice-panel')).toHaveLength(1);
    expect(buttonByText(page, 'Whole source')?.getAttribute('aria-pressed')).toBe('true');
    expect(buttonByText(page, 'Random draw')?.getAttribute('aria-pressed')).toBe('false');
  });

  it.each([
    ['full_source', 'Whole source'],
    ['random_draw', 'Random draw'],
    ['review_retry', 'Random draw'],
  ])('comes back to a running practice of %s', (mode, heading) => {
    TestBed.inject(PracticeStore).practiceSession.set({
      id: 'session-1',
      project_id: appProject.id,
      mode,
      source_id: null,
      status: 'active',
      question_ids: [],
      questions: [],
      attempts: [],
      created_at: '2026-06-17T00:00:00Z',
    } as never);
    expect(render().querySelector('h1')?.textContent).toBe(heading);
  });
});
