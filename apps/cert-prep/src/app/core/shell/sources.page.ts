import { Component, ChangeDetectionStrategy } from '@angular/core';
import { RouterLink } from '@angular/router';
import { QuestionsPanelComponent } from '../../authoring/feature';
import { AppIconComponent, PageHeadComponent } from '../ui';
import { HlmAlert } from '@spartan-ng/helm/alert';
import { CORE_TEXTS, injectTexts } from '../domain';
import { SourceImportPanelComponent } from '../../source-library/feature';

@Component({
  selector: 'app-sources-page',
  imports: [RouterLink, QuestionsPanelComponent, SourceImportPanelComponent, AppIconComponent, PageHeadComponent, HlmAlert],
  templateUrl: './sources.page.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  host: { class: 'block' },
})
export class SourcesPage {
  protected readonly texts = injectTexts(CORE_TEXTS);

  // A layout of the two panels with no state or logic: Question Authoring's
  // QuestionsStore reloads the questions on Source Library's source activity
  // (D19).
}
