import { TestBed } from '@angular/core/testing';
import { CURRENT_LANGUAGE } from '../../core/domain';
import { ReviewDisplayService } from './review-display.service';

describe('ReviewDisplayService', () => {
  let service: ReviewDisplayService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ReviewDisplayService);
  });

  it('names a source, or says that it was removed, in both languages', () => {
    const sources = [{ id: 'source-1', filename: 'guide.pdf' }];
    const labels = () =>
      ['source-1', 'missing', null].map((id) => service.sourceLabel(sources, id));

    expect(labels()).toEqual(['guide.pdf', 'Removed source', 'No source']);
    TestBed.inject(CURRENT_LANGUAGE).set('zh-Hant');
    expect(labels()).toEqual(['guide.pdf', '已移除的教材', '沒有教材']);
  });

  it('does not take a source for removed before the sources are known', () => {
    expect(service.sourceLabel(null, 'source-1')).toBe('Source');
    expect(service.sourceLabel(null, null)).toBe('No source');
  });

  it('cites a page question by its page', () => {
    expect(service.citationLabel({ citation_page: 3 })).toBe('Page 3');
    expect(
      service.citationLabel({
        citation_page: 3,
        citation_start_ms: null,
        citation_end_ms: null,
      }),
    ).toBe('Page 3');
  });

  it('cites a recording question by its time range, as the evidence preview shows it', () => {
    expect(
      service.citationLabel({
        citation_page: null,
        citation_start_ms: 192_000,
        citation_end_ms: 220_500,
      }),
    ).toBe('3:12 – 3:40');
  });

  it('keeps the existing label for a question with neither page nor time range', () => {
    expect(service.citationLabel({ citation_page: null })).toBe('Page n/a');
    expect(
      service.citationLabel({
        citation_page: null,
        citation_start_ms: null,
        citation_end_ms: null,
      }),
    ).toBe('Page n/a');
  });

  it('formats page labels', () => {
    expect(service.pageLabel(3)).toBe('Page 3');
    expect(service.pageLabel(null)).toBe('Page n/a');
  });
});
