import {
  computed,
  inject,
  InjectionToken,
  signal,
  type Signal,
  type WritableSignal,
} from '@angular/core';
import type { Language } from './language';

/** The texts of one context in every language, with the same keys in each. */
export type Texts<T> = Readonly<Record<Language, T>>;

/**
 * Defines the texts of one context. The English texts set the shape; a key
 * that is missing or extra in the other language does not compile.
 */
export function defineTexts<T extends object>(
  en: T,
  zhHant: NoInfer<T>,
): Texts<T> {
  return { en, 'zh-Hant': zhHant };
}

/** The language on screen. Only `LanguageStore` changes it. */
export const CURRENT_LANGUAGE = new InjectionToken<WritableSignal<Language>>(
  'CURRENT_LANGUAGE',
  { providedIn: 'root', factory: () => signal<Language>('en') },
);

/** The texts of one context in the language on screen; they follow a switch. */
export function injectTexts<T>(texts: Texts<T>): Signal<T> {
  const language = inject(CURRENT_LANGUAGE);
  return computed(() => texts[language()]);
}

/**
 * A text kept in a store. A function is worded when it is read, so a message
 * that is on screen follows a switch of the language; a plain string comes from
 * outside the app (the backend, the desktop host) and stays as it is.
 */
export type Message = string | (() => string);

export function messageText(message: Message): string {
  return typeof message === 'function' ? message() : message;
}

/**
 * Gives a record or an error texts that are worded when they are read, so what
 * a store keeps follows a switch of the language. A copy made by spreading it
 * keeps the words of that moment.
 */
export function withMessages<T extends object, K extends string>(
  target: T,
  messages: Readonly<Record<K, Message>>,
): T & Record<K, string> {
  for (const [key, message] of Object.entries<Message>(messages)) {
    Object.defineProperty(target, key, {
      get: () => messageText(message),
      enumerable: true,
      configurable: true,
    });
  }
  return target as T & Record<K, string>;
}

export interface MessageSignal extends Signal<string | null> {
  /** What was set, to keep it elsewhere without fixing its language. */
  readonly message: Signal<Message | null>;
  set(message: Message | null): void;
}

/** A signal that takes a `Message` and reads as its text. */
export function messageSignal(): MessageSignal {
  const message = signal<Message | null>(null);
  const text = computed(() => {
    const current = message();
    return current === null ? null : messageText(current);
  });
  return Object.assign(text, {
    message: message.asReadonly(),
    set: (next: Message | null): void => message.set(next),
  });
}
