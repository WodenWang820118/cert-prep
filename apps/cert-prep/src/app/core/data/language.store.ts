import { DOCUMENT, inject, Injectable } from '@angular/core';
import {
  CURRENT_LANGUAGE,
  LANGUAGE_STORAGE_KEY,
  languageFrom,
  languageOfSystem,
  type Language,
} from '../domain';

/**
 * The language of the app: the one the learner chose, else the system's. The
 * choice stays on this computer.
 */
@Injectable({ providedIn: 'root' })
export class LanguageStore {
  private readonly current = inject(CURRENT_LANGUAGE);
  private readonly document = inject(DOCUMENT);

  readonly language = this.current.asReadonly();

  constructor() {
    this.show(this.savedLanguage() ?? languageOfSystem(navigator.language));
  }

  choose(language: Language): void {
    this.show(language);
    try {
      localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
    } catch (error) {
      console.warn('Unable to keep the chosen language.', error);
    }
  }

  private show(language: Language): void {
    this.current.set(language);
    this.document.documentElement.lang = language;
  }

  private savedLanguage(): Language | null {
    try {
      return languageFrom(localStorage.getItem(LANGUAGE_STORAGE_KEY));
    } catch {
      return null;
    }
  }
}
