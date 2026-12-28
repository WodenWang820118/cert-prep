import { TestBed } from '@angular/core/testing';
import { CERT_PREP_API } from '../../../core/data';
import { appProject, secondAppProject } from '../../../core/testing';
import { ProjectStore } from '../../data';
import { ProjectSelectComponent } from './project-select.component';

describe('ProjectSelectComponent', () => {
  let store: ProjectStore;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ProjectSelectComponent],
      providers: [{ provide: CERT_PREP_API, useValue: {} }],
    });
    store = TestBed.inject(ProjectStore);
  });

  function render() {
    const fixture = TestBed.createComponent(ProjectSelectComponent);
    const selected: string[] = [];
    fixture.componentInstance.projectSelected.subscribe((id) => selected.push(id));
    fixture.autoDetectChanges();
    const select = () =>
      (fixture.nativeElement as HTMLElement).querySelector('select');
    const choose = (value: string) => {
      const element = select();
      if (element === null) throw new Error('Expected the project select.');
      element.value = value;
      element.dispatchEvent(new Event('change'));
    };
    return { fixture, select, choose, selected };
  }

  function dialogForm(): HTMLFormElement | null {
    return document.querySelector('[role="dialog"] form');
  }

  it('shows nothing without a project', () => {
    expect(render().select()).toBeNull();
  });

  it('shows the open project and emits another one the learner picks', () => {
    store.projects.set([appProject, secondAppProject]);
    store.select(secondAppProject.id);
    const { select, choose, selected } = render();
    expect(select()?.getAttribute('aria-label')).toBe('Project');
    expect(Array.from(select()?.options ?? []).map((option) => option.text.trim())).toEqual([
      appProject.name,
      secondAppProject.name,
      'New project',
    ]);
    expect(select()?.value).toBe(secondAppProject.id);

    choose(appProject.id);
    expect(selected).toEqual([appProject.id]);
    expect(dialogForm()).toBeNull();
  });

  it('opens the form for a new project and emits the project it creates', async () => {
    store.projects.set([appProject]);
    store.select(appProject.id);
    vi.spyOn(store, 'createFromForm').mockImplementation((onCreated) =>
      onCreated?.(secondAppProject),
    );
    const { fixture, select, choose, selected } = render();

    choose('');
    // The entry is no project: the select stays on the open one.
    expect(select()?.value).toBe(appProject.id);
    expect(selected).toEqual([]);
    await vi.waitFor(() => expect(dialogForm()).not.toBeNull());

    dialogForm()?.dispatchEvent(new Event('submit'));
    expect(selected).toEqual([secondAppProject.id]);
    await vi.waitFor(() => expect(dialogForm()).toBeNull());
    fixture.destroy();
  });
});
