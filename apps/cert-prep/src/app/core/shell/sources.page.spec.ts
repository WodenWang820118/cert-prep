import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { CERT_PREP_API } from '../data';
import { SourcesPage } from './sources.page';

describe('SourcesPage', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [SourcesPage],
      providers: [{ provide: CERT_PREP_API, useValue: {} }, provideRouter([])],
    });
  });

  it('renders the source import and question regions', () => {
    const fixture = TestBed.createComponent(SourcesPage);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('h1')?.textContent).toBe('Sources');
    expect(
      fixture.nativeElement.querySelector('a[href="/sources/capture"]')?.textContent,
    ).toContain('Capture Workbench');
    expect(fixture.nativeElement.textContent).toContain('Workspace ready');
    expect(fixture.nativeElement.textContent).toContain('Source files');
    expect(fixture.nativeElement.querySelector('app-questions-panel h2')?.textContent).toBe('Questions');
    expect(
      fixture.nativeElement.querySelector('[aria-label="Runtime status"]'),
    ).toBeNull();
  });
});
