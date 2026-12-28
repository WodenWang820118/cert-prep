import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { HlmAlert } from '@spartan-ng/helm/alert';
import { HlmNativeSelect } from '@spartan-ng/helm/native-select';
import { RuntimeSettingsComponent } from '../../runtime/feature';
import { LanguageStore } from '../data';
import { CORE_TEXTS, injectTexts, LANGUAGES, type Language } from '../domain';
import { PageHeadComponent } from '../ui';

/** The language, the local service with its devices, and what the app is. */
@Component({
  selector: 'app-settings-page',
  imports: [PageHeadComponent, RuntimeSettingsComponent, HlmAlert, HlmNativeSelect],
  templateUrl: './settings.page.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  host: { class: 'block' },
})
export class SettingsPage {
  protected readonly texts = injectTexts(CORE_TEXTS);
  protected readonly language = inject(LanguageStore);
  protected readonly languages = LANGUAGES;

  protected chooseLanguage(language: Language): void {
    this.language.choose(language);
  }
}
