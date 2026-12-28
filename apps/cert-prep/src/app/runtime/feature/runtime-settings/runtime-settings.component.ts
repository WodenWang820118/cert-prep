import {
  Component,
  afterNextRender,
  computed,
  inject,
  ChangeDetectionStrategy,
  DestroyRef,
  signal,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import type { DevicePreferenceUpdate } from '@cert-prep/api';
import {
  DesktopRuntimeStore,
  DevicePreferenceStore,
  DeviceViewModelService,
  HealthStore,
  RuntimeHealthViewModelFacade,
} from '../../data';
import { RUNTIME_TEXTS } from '../../domain';
import { injectTexts } from '../../../core/domain';
import {
  RuntimeDeviceSectionComponent,
  RuntimeStatusRowComponent,
} from '../../ui';
import { OperationStore } from '../../../core/data';
import { ButtonComponent } from '../../../core/ui';
import { HlmProgressImports } from '@spartan-ng/helm/progress';
import { HlmTabsImports } from '@spartan-ng/helm/tabs';

/** The state of the local service, the engine and the model, and the device they use. */
@Component({
  selector: 'app-runtime-settings',
  imports: [
    NgTemplateOutlet,
    RuntimeStatusRowComponent,
    RuntimeDeviceSectionComponent,
    ButtonComponent,
    HlmProgressImports,
    HlmTabsImports,
  ],
  templateUrl: './runtime-settings.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './runtime-settings.component.css',
  host: { class: 'block' },
})
export class RuntimeSettingsComponent {
  protected readonly runtimeTabKey = 'runtime-settings-runtime';
  protected readonly deviceTabKey = 'runtime-settings-device';

  protected readonly texts = injectTexts(RUNTIME_TEXTS);
  protected readonly selectedTab = signal<string>(this.runtimeTabKey);

  protected readonly desktopRuntime = inject(DesktopRuntimeStore);
  protected readonly health = inject(HealthStore);
  protected readonly operations = inject(OperationStore);
  protected readonly devicePreference = inject(DevicePreferenceStore);
  private readonly deviceViewModels = inject(DeviceViewModelService);
  private readonly healthViewModels = inject(RuntimeHealthViewModelFacade);

  protected readonly viewModel = this.healthViewModels.viewModel;

  protected readonly deviceViewModel = computed(() =>
    this.deviceViewModels.create(
      this.health.llmHealth()?.device ?? null,
      this.devicePreference.preference(),
      this.devicePreference.saving(),
      this.devicePreference.error(),
    ),
  );

  constructor() {
    // The store counts its consumers, so a screen that is destroyed before its
    // first render must not close what it never opened.
    let opened = false;
    afterNextRender(() => {
      opened = true;
      this.devicePreference.open();
    });
    inject(DestroyRef).onDestroy(() => {
      if (opened) this.devicePreference.close();
    });
  }

  protected readonly modelDownloadActionLabel = computed(() =>
    this.health.modelDownload()?.phase === 'failed'
      ? this.texts().model.retry(this.health.configuredModelName())
      : this.texts().model.download(this.health.configuredModelName()),
  );

  protected readonly hasLLMEngineInstallation = computed(() => {
    const kind = this.health.llmEngineInstall()?.kind;
    return kind === 'ollama';
  });

  protected chooseDevice(update: DevicePreferenceUpdate): void {
    this.devicePreference.choose(update);
  }

  protected refreshAll(): void {
    if (this.desktopRuntime.isBackendReady()) {
      this.health.refresh();
      return;
    }
    this.desktopRuntime.load().subscribe();
  }
}
