/** The languages the app is drawn in. The value is also the document's `lang`. */
export type Language = 'zh-Hant' | 'en';

/** Every language with the name its own readers know it by. */
export const LANGUAGES: readonly {
  readonly value: Language;
  readonly name: string;
}[] = [
  { value: 'zh-Hant', name: '繁體中文' },
  { value: 'en', name: 'English' },
];

export const LANGUAGE_STORAGE_KEY = 'certPrepLanguage';

const TRADITIONAL_CHINESE_TAG = /^zh-(?:hant|tw|hk|mo)(?:-|$)/i;

/** Traditional Chinese systems get Chinese; every other system gets English. */
export function languageOfSystem(systemTag: string): Language {
  return TRADITIONAL_CHINESE_TAG.test(systemTag) ? 'zh-Hant' : 'en';
}

export function languageFrom(value: string | null): Language | null {
  return LANGUAGES.find((language) => language.value === value)?.value ?? null;
}

/**
 * The `lang` of a source's own text, from the language the learner gave it.
 * It keeps Japanese and Chinese glyph shapes apart, whichever language the app
 * is drawn in; a source without one known language gets no `lang`.
 */
export function contentLanguage(
  languageHint: string | null | undefined,
): string | null {
  return languageHint === 'ja' ||
    languageHint === 'zh-Hant' ||
    languageHint === 'zh-Hans' ||
    languageHint === 'en'
    ? languageHint
    : null;
}
