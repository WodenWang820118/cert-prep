import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  ElementRef,
  Input,
  OnChanges,
  Output,
  viewChildren,
} from '@angular/core';
import { HlmBadge } from '@spartan-ng/helm/badge';
import { injectTexts } from '../../core/domain';
import { RadioRowDirective } from '../../core/ui';
import {
  RUNTIME_TEXTS,
  type DeviceOptionView,
  type DevicePreferenceUpdate,
  type DeviceSectionViewModel,
} from '../domain';

@Component({
  selector: 'app-runtime-device-section',
  imports: [HlmBadge, RadioRowDirective],
  template: `
    <section
      class="grid gap-4 p-5"
      [attr.aria-labelledby]="groupId + '-title'"
    >
      <h3 [id]="groupId + '-title'" class="sr-only">{{ viewModel.title }}</h3>

      @if (viewModel.externalNote; as note) {
        <div class="grid gap-1 rounded-md bg-selected px-4 py-3" role="note">
          <p>{{ note.meaning }}</p>
          <p>{{ note.action }}</p>
        </div>
      }

      @if (viewModel.showChooser) {
        <fieldset class="grid gap-2" [disabled]="viewModel.busy">
          <legend class="sr-only">{{ texts().device.choose }}</legend>
          @for (opt of viewModel.options; track opt.id) {
            <label
              appRadioRow
              [selected]="opt.id === viewModel.selectedId"
              [unavailable]="opt.disabled || viewModel.busy"
              [for]="groupId + '-' + opt.id"
            >
              <input
                #optionInput
                type="radio"
                [id]="groupId + '-' + opt.id"
                [name]="groupId"
                [value]="opt.value"
                [checked]="opt.id === viewModel.selectedId"
                [disabled]="opt.disabled || viewModel.busy"
                (change)="onOptionSelect(opt)"
              />
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-2">
                  <span>{{ opt.label }}</span>
                  @if (opt.classificationLabel) {
                    <span class="text-sm text-muted-foreground">{{
                      opt.classificationLabel
                    }}</span>
                  }
                  @if (opt.backendLabel) {
                    <span hlmBadge>{{ opt.backendLabel }}</span>
                  }
                </div>
                @if (opt.disabledNote) {
                  <p class="text-sm text-muted-foreground">
                    {{ opt.disabledNote }}
                  </p>
                }
              </div>
            </label>
          }
        </fieldset>
      }

      @if (viewModel.statusLine; as status) {
        <p class="text-muted-foreground" aria-live="polite">
          {{ status.text }}
        </p>
      }

      @if (viewModel.error; as err) {
        <p class="text-attention" role="alert">
          {{ err }}
        </p>
      }
    </section>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RuntimeDeviceSectionComponent implements OnChanges {
  private static nextId = 0;
  protected readonly texts = injectTexts(RUNTIME_TEXTS);
  protected readonly groupId = `device-preference-${RuntimeDeviceSectionComponent.nextId++}`;
  private readonly optionInputs =
    viewChildren<ElementRef<HTMLInputElement>>('optionInput');
  @Input({ required: true }) viewModel!: DeviceSectionViewModel;
  @Output() readonly choose = new EventEmitter<DevicePreferenceUpdate>();

  ngOnChanges(): void {
    // Native radio selection changes even when a failed PUT leaves the model
    // unchanged. Restore the DOM as well as Angular's cached checked binding.
    if (!this.viewModel.busy) {
      const selectedInputId = `${this.groupId}-${this.viewModel.selectedId}`;
      for (const input of this.optionInputs()) {
        input.nativeElement.checked =
          input.nativeElement.id === selectedInputId;
      }
    }
  }

  protected onOptionSelect(opt: DeviceOptionView): void {
    if (opt.disabled || this.viewModel.busy) {
      return;
    }
    if (opt.mode === 'auto') {
      this.choose.emit({ mode: 'auto' });
    } else if (opt.mode === 'cpu') {
      this.choose.emit({ mode: 'cpu' });
    } else if (opt.mode === 'adapter' && opt.adapterKey) {
      this.choose.emit({ mode: 'adapter', adapter_key: opt.adapterKey });
    }
  }
}
