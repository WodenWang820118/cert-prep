import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { WrongAnswerRetryStore } from '../../practice/data';
import { SourceImportStore } from '../../source-library/data';
import { CERT_PREP_API } from '../data';
import { appSource, secondAppSource } from '../testing';
import { TopBarComponent } from './top-bar.component';

describe('TopBarComponent', () => {
  it('names the four destinations and counts the sources and the open mistakes', () => {
    TestBed.configureTestingModule({
      imports: [TopBarComponent],
      providers: [{ provide: CERT_PREP_API, useValue: {} }, provideRouter([])],
    });
    const fixture = TestBed.createComponent(TopBarComponent);
    fixture.detectChanges();
    const words = () =>
      Array.from(
        (fixture.nativeElement as HTMLElement).querySelectorAll('nav a'),
      ).map((link) => link.textContent?.replace(/\s+/gu, ' ').trim());
    expect(words()).toEqual(['Sources', 'Practice', 'Mistakes', 'Settings']);

    TestBed.inject(SourceImportStore).sources.set([appSource, secondAppSource]);
    TestBed.inject(WrongAnswerRetryStore).wrongAnswers.set([{} as never]);
    fixture.detectChanges();
    expect(words()).toEqual(['Sources 2', 'Practice', 'Mistakes 1', 'Settings']);
  });
});
