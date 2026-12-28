import { TestBed } from '@angular/core/testing';
import { PageHeadComponent } from './page-head.component';

describe('PageHeadComponent', () => {
  it.each([
    ['questions-heading', 'questions-heading'],
    [null, null],
  ])('gives the heading the id %s', (headingId, id) => {
    const fixture = TestBed.createComponent(PageHeadComponent);
    fixture.componentRef.setInput('heading', 'Questions');
    fixture.componentRef.setInput('headingId', headingId);
    fixture.detectChanges();

    const heading = (fixture.nativeElement as HTMLElement).querySelector('h2');
    expect(heading?.getAttribute('id')).toBe(id);
  });
});
