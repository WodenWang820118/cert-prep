import {
  ChangeDetectionStrategy,
  Component,
  input,
  output,
} from '@angular/core';
import type {
  QuestionEditorAction,
  QuestionEditorViewModel,
} from '../../domain';
import { AUTHORING_TEXTS, displayChoice, formatChoiceKey } from '../../domain';
import { injectTexts } from '../../../core/domain';
import {
  AiInferredAnswerBadgeComponent,
  AppIconComponent,
  ButtonComponent,
} from '../../../core/ui';
import { HlmAlert } from '@spartan-ng/helm/alert';
import { HlmInput } from '@spartan-ng/helm/input';
import { HlmNativeSelect } from '@spartan-ng/helm/native-select';
import { HlmTextarea } from '@spartan-ng/helm/textarea';

@Component({
  selector: 'app-question-editor-card',
  imports: [AiInferredAnswerBadgeComponent, AppIconComponent, ButtonComponent, HlmAlert, HlmInput, HlmNativeSelect, HlmTextarea],
  templateUrl: './question-editor-card.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class QuestionEditorCardComponent {
  readonly model = input.required<QuestionEditorViewModel>();
  readonly action = output<QuestionEditorAction>();
  protected readonly texts = injectTexts(AUTHORING_TEXTS);
  protected readonly displayChoice = displayChoice;

  protected choiceKey(index: number): string {
    return formatChoiceKey(index);
  }

  protected emit(action: QuestionEditorAction): void {
    this.action.emit(action);
  }

  protected valueFrom(event: Event): string {
    return (
      event.target as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    ).value;
  }
}
