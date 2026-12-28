import { effect, inject, Injectable, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { TitleStrategy, type RouterStateSnapshot } from '@angular/router';
import { CORE_TEXTS, injectTexts, type PageTitleKey } from '../domain';

/** The route's `title` names a page title of the texts; it follows the language. */
@Injectable()
export class PageTitleStrategy extends TitleStrategy {
  private readonly title = inject(Title);
  private readonly texts = injectTexts(CORE_TEXTS);
  private readonly page = signal<PageTitleKey | null>(null);

  constructor() {
    super();
    effect(() => {
      const page = this.page();
      if (page !== null) {
        this.title.setTitle(`${this.texts().pageTitles[page]} - Cert Prep`);
      }
    });
  }

  override updateTitle(snapshot: RouterStateSnapshot): void {
    const title = this.buildTitle(snapshot);
    this.page.set(
      title !== undefined && title in this.texts().pageTitles
        ? (title as PageTitleKey)
        : null,
    );
  }
}
