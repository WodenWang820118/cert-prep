import { TestBed } from '@angular/core/testing';
import { LANGUAGE_STORAGE_KEY } from '../domain';
import { LanguageStore } from './language.store';

describe('LanguageStore', () => {
  beforeEach(() => localStorage.clear());

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    document.documentElement.lang = '';
  });

  function systemLanguage(tag: string): void {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue(tag);
  }

  it.each([
    ['zh-TW', 'zh-Hant'],
    ['zh-HK', 'zh-Hant'],
    ['zh-MO', 'zh-Hant'],
    ['zh-Hant', 'zh-Hant'],
    ['zh-Hant-TW', 'zh-Hant'],
    ['zh-CN', 'en'],
    ['zh-Hans-HK', 'en'],
    ['ja-JP', 'en'],
    ['en-US', 'en'],
  ])('starts a %s system in %s', (tag, language) => {
    systemLanguage(tag);

    expect(TestBed.inject(LanguageStore).language()).toBe(language);
    expect(document.documentElement.lang).toBe(language);
  });

  it('prefers the saved language to the system language', () => {
    systemLanguage('zh-TW');
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');

    expect(TestBed.inject(LanguageStore).language()).toBe('en');
  });

  it('ignores a saved value it does not know', () => {
    systemLanguage('zh-TW');
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'fr');

    expect(TestBed.inject(LanguageStore).language()).toBe('zh-Hant');
  });

  it('shows and keeps the chosen language', () => {
    systemLanguage('en-US');
    const store = TestBed.inject(LanguageStore);

    store.choose('zh-Hant');

    expect(store.language()).toBe('zh-Hant');
    expect(document.documentElement.lang).toBe('zh-Hant');
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('zh-Hant');
  });

  it('still switches when the choice cannot be kept', () => {
    systemLanguage('en-US');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage is full');
    });
    const store = TestBed.inject(LanguageStore);

    store.choose('zh-Hant');

    expect(store.language()).toBe('zh-Hant');
  });
});
