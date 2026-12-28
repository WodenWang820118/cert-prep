import { TestBed } from '@angular/core/testing';
import { CERT_PREP_API, OperationStore } from '../../../core/data';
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
    const created: string[] = [];
    fixture.componentInstance.projectSelected.subscribe((id) => selected.push(id));
    fixture.componentInstance.projectCreated.subscribe((id) => created.push(id));
    fixture.autoDetectChanges();
    const select = () =>
      (fixture.nativeElement as HTMLElement).querySelector('select');
    const choose = (value: string) => {
      const element = select();
      if (element === null) throw new Error('Expected the project select.');
      element.value = value;
      element.dispatchEvent(new Event('change'));
    };
    const newProject = () =>
      (fixture.nativeElement as HTMLElement).querySelector('button');
    return { fixture, select, choose, newProject, selected, created };
  }

  function dialogForm(): HTMLFormElement | null {
    return document.querySelector('[role="dialog"] form');
  }

  function closeDialog(): void {
    document
      .querySelector<HTMLButtonElement>('[role="dialog"] button[hlmDialogClose]')
      ?.click();
  }

  it('shows nothing without a project', () => {
    const { select, newProject } = render();
    expect(select()).toBeNull();
    expect(newProject()).toBeNull();
  });

  it('lists the projects alone and emits another one the learner picks', () => {
    store.projects.set([appProject, secondAppProject]);
    store.select(secondAppProject.id);
    const { select, choose, selected } = render();
    expect(select()?.getAttribute('aria-label')).toBe('Project');
    expect(Array.from(select()?.options ?? []).map((option) => option.text.trim())).toEqual([
      appProject.name,
      secondAppProject.name,
    ]);
    expect(select()?.value).toBe(secondAppProject.id);

    choose(appProject.id);
    expect(selected).toEqual([appProject.id]);
    expect(dialogForm()).toBeNull();
  });

  it('opens the form with its own button and emits the project it creates', async () => {
    store.projects.set([appProject]);
    store.select(appProject.id);
    vi.spyOn(store, 'createFromForm').mockImplementation((onCreated) =>
      onCreated?.(secondAppProject),
    );
    const { fixture, newProject, selected, created } = render();

    expect(newProject()?.textContent?.trim()).toBe('New project');
    newProject()?.click();
    await vi.waitFor(() => expect(dialogForm()).not.toBeNull());

    dialogForm()?.dispatchEvent(new Event('submit'));
    await vi.waitFor(() => expect(created).toEqual([secondAppProject.id]));
    expect(dialogForm()).toBeNull();
    expect(selected).toEqual([]);

    // The next closing of the form creates nothing.
    newProject()?.click();
    await vi.waitFor(() => expect(dialogForm()).not.toBeNull());
    closeDialog();
    await vi.waitFor(() => expect(dialogForm()).toBeNull());
    expect(created).toEqual([secondAppProject.id]);
    fixture.destroy();
  });

  it('takes the message of a failed creation with it when it closes', async () => {
    const operations = TestBed.inject(OperationStore);
    store.projects.set([appProject]);
    store.select(appProject.id);
    vi.spyOn(store, 'createFromForm').mockImplementation(() =>
      operations.fail('The disk is full.'),
    );
    const { fixture, newProject, created } = render();
    newProject()?.click();
    await vi.waitFor(() => expect(dialogForm()).not.toBeNull());
    dialogForm()?.dispatchEvent(new Event('submit'));
    await vi.waitFor(() =>
      expect(dialogForm()?.textContent).toContain('The disk is full.'),
    );

    closeDialog();
    await vi.waitFor(() => expect(dialogForm()).toBeNull());
    expect(operations.error()).toBeNull();
    expect(created).toEqual([]);
    fixture.destroy();
  });
});
