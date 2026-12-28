import { Component, ChangeDetectionStrategy } from '@angular/core';
import { QuestionsPanelComponent } from '../../authoring/feature';
import { AppIconComponent, PageHeadComponent } from '../ui';
import { HlmAlert } from '@spartan-ng/helm/alert';
import { CORE_TEXTS, injectTexts } from '../domain';
import { SourceImportPanelComponent } from '../../source-library/feature';

@Component({
  selector: 'app-questions-page',
  imports: [QuestionsPanelComponent, SourceImportPanelComponent, AppIconComponent, PageHeadComponent, HlmAlert],
  templateUrl: './questions.page.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  host: { class: 'block' },
})
export class QuestionsPage {
  protected readonly texts = injectTexts(CORE_TEXTS);

  // A layout of the two panels with no state or logic: Question Authoring's
  // QuestionsStore reloads the questions on Source Library's source activity
  // (D19).
}
