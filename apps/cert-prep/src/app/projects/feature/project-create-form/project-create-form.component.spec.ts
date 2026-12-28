import { TestBed } from '@angular/core/testing';
import { CERT_PREP_API, OperationStore } from '../../../core/data';
import { appProject } from '../../../core/testing';
import { ProjectStore } from '../../data';
import { ProjectCreateFormComponent } from './project-create-form.component';

describe('ProjectCreateFormComponent', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ProjectCreateFormComponent],
      providers: [{ provide: CERT_PREP_API, useValue: {} }],
    });
  });

  function submit(root: HTMLElement): void {
    root.querySelector('form')?.dispatchEvent(new Event('submit'));
  }

  it('creates the named project and hands on its id', () => {
    const store = TestBed.inject(ProjectStore);
    const createFromForm = vi
      .spyOn(store, 'createFromForm')
      .mockImplementation((onCreated) => onCreated?.(appProject));
    const fixture = TestBed.createComponent(ProjectCreateFormComponent);
    const created: string[] = [];
    fixture.componentInstance.created.subscribe((id) => created.push(id));
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('button')?.disabled).toBe(true);

    store.setProjectName('Security Study');
    fixture.detectChanges();
    expect(root.querySelector('button')?.disabled).toBe(false);
    submit(root);

    expect(createFromForm).toHaveBeenCalledTimes(1);
    expect(created).toEqual([appProject.id]);
  });

  it.each([
    [true, 'The disk is full.'],
    [false, undefined],
  ])('says why it failed only where the shell cannot (%s)', (showsFailure, text) => {
    vi.spyOn(TestBed.inject(ProjectStore), 'createFromForm').mockReturnValue();
    const operations = TestBed.inject(OperationStore);
    operations.fail(() => 'An older message.');
    const fixture = TestBed.createComponent(ProjectCreateFormComponent);
    fixture.componentRef.setInput('showsFailure', showsFailure);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('[role="alert"]')).toBeNull();

    submit(root);
    operations.fail(() => 'The disk is full.');
    fixture.detectChanges();
    expect(root.querySelector('[role="alert"]')?.textContent).toBe(text);
  });
});
