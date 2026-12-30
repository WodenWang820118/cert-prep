import { TestBed } from '@angular/core/testing';
import { CURRENT_LANGUAGE } from '../../../core/domain';
import { PassageComponent } from './passage.component';

describe('PassageComponent', () => {
  function show(text: string | null) {
    const fixture = TestBed.createComponent(PassageComponent);
    fixture.componentRef.setInput('text', text);
    fixture.componentRef.setInput('contentLanguage', 'ja');
    fixture.componentRef.setInput('citation', 'reading.pdf, Page 4');
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;
    const region = () => element.querySelector<HTMLElement>('[role="region"]');
    return { fixture, element, region };
  }

  it('is a named region that the Tab key reaches, in the language of the source', () => {
    const { element, region } = show('猫は眠る。\n犬は走る。');

    expect(region()?.tabIndex).toBe(0);
    const titleId = region()?.getAttribute('aria-labelledby') ?? '';
    const title = element.querySelector(`#${titleId}`);
    expect(title?.textContent?.trim()).toBe('Passage');
    // Another spec may have set the language of the document itself.
    expect(element.contains(title?.closest('[lang]') ?? null)).toBe(false);
    expect(region()?.querySelector('[lang]')?.getAttribute('lang')).toBe('ja');

    TestBed.inject(CURRENT_LANGUAGE).set('zh-Hant');
    TestBed.tick();
    expect(title?.textContent?.trim()).toBe('文章');
  });

  it('stays where the learner reads until another text comes', () => {
    const { fixture, region } = show('猫は眠る。');
    const box = region();
    if (!box) throw new Error('The passage is not on the page.');
    box.scrollTop = 40;

    fixture.componentRef.setInput('text', '猫は眠る。');
    fixture.detectChanges();
    expect(region()).toBe(box);
    expect(box.scrollTop).toBe(40);

    fixture.componentRef.setInput('text', '犬は走る。');
    fixture.detectChanges();
    expect(box.scrollTop).toBe(0);
  });

  it('says where to look a passage up that was not read', () => {
    const { element, region } = show(null);

    expect(region()).toBeNull();
    expect(element.textContent).toContain(
      'The passage of this question could not be read; please look at the original file.',
    );
    expect(element.textContent).toContain('reading.pdf, Page 4');
  });
});
