import { Component, inject, ChangeDetectionStrategy } from '@angular/core';
import { DesktopRuntimeStore } from '../data';
import { HealthStore } from '../data';
import { RUNTIME_TEXTS } from '../domain';
import { injectTexts } from '../../core/domain';
import { HlmDialogImports } from '@spartan-ng/helm/dialog';
import { ButtonComponent } from '../../core/ui';

@Component({
  selector: 'app-runtime-consent-dialogs',
  imports: [ButtonComponent, HlmDialogImports],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <hlm-dialog
      [state]="desktopRuntime.installConsentVisible() ? 'open' : 'closed'"
      [disableClose]="desktopRuntime.installStarting()"
      [closeOnOutsidePointerEvents]="false"
      (closed)="desktopRuntime.setInstallConsentVisible(false)"
    >
      <hlm-dialog-content
        *hlmDialogPortal="let ctx"
        class="w-[min(92vw,544px)] max-w-none sm:max-w-none"
        [showCloseButton]="!desktopRuntime.installStarting()"
        [closeLabel]="texts().consent.close"
      >
        <hlm-dialog-header
          ><h3 hlmDialogTitle class="pe-10">{{ texts().consent.backendTitle }}</h3></hlm-dialog-header
        >
        <div class="grid gap-3">
          <p>{{ texts().consent.backendQuestion }}</p>
          <p class="text-muted-foreground">
            {{ texts().consent.backendDetail }}
          </p>
          <div class="flex flex-wrap justify-end gap-2 pt-2">
            <button
              appButton
              type="button"
              [disabled]="desktopRuntime.installStarting()"
              (click)="desktopRuntime.cancelInstallConsent()"
            >
              {{ texts().consent.cancel }}
            </button>
            <button
              appButton
              variant="main"
              type="button"
              icon="lucideDownload"
              [busy]="desktopRuntime.installStarting()"
              (click)="desktopRuntime.confirmPythonRuntimeInstallation()"
            >
              {{ texts().consent.install }}
            </button>
          </div>
        </div>
      </hlm-dialog-content>
    </hlm-dialog>

    <hlm-dialog
      [state]="health.modelDownloadConsentVisible() ? 'open' : 'closed'"
      [disableClose]="health.modelDownloadStarting()"
      [closeOnOutsidePointerEvents]="false"
      (closed)="health.setModelDownloadConsentVisible(false)"
    >
      <hlm-dialog-content
        *hlmDialogPortal="let ctx"
        class="w-[min(92vw,512px)] max-w-none sm:max-w-none"
        [showCloseButton]="!health.modelDownloadStarting()"
        [closeLabel]="texts().consent.close"
      >
        <hlm-dialog-header
          ><h3 hlmDialogTitle class="pe-10">{{ texts().consent.modelTitle }}</h3></hlm-dialog-header
        >
        <div class="grid gap-3">
          <p>
            {{
              texts().consent.modelQuestion(
                health.configuredModelName(),
                health.llmProviderLabel()
              )
            }}
          </p>
          <p class="text-muted-foreground">
            {{ texts().consent.modelDetail }}
          </p>
          <div class="flex flex-wrap justify-end gap-2 pt-2">
            <button
              appButton
              type="button"
              [disabled]="health.modelDownloadStarting()"
              (click)="health.cancelModelDownloadConsent()"
            >
              {{ texts().consent.cancel }}
            </button>
            <button
              appButton
              variant="main"
              type="button"
              icon="lucideDownload"
              [busy]="health.modelDownloadStarting()"
              (click)="health.confirmModelDownload()"
            >
              {{ texts().consent.download }}
            </button>
          </div>
        </div>
      </hlm-dialog-content>
    </hlm-dialog>

    <hlm-dialog
      [state]="health.llmEngineInstallConsentVisible() ? 'open' : 'closed'"
      [disableClose]="health.llmEngineInstallStarting()"
      [closeOnOutsidePointerEvents]="false"
      (closed)="health.setLLMEngineInstallConsentVisible(false)"
    >
      <hlm-dialog-content
        *hlmDialogPortal="let ctx"
        class="w-[min(92vw,544px)] max-w-none sm:max-w-none"
        [showCloseButton]="!health.llmEngineInstallStarting()"
        [closeLabel]="texts().consent.close"
      >
        <hlm-dialog-header
          ><h3 hlmDialogTitle class="pe-10">{{ texts().consent.ollamaTitle }}</h3></hlm-dialog-header
        >
        <div class="grid gap-3">
          <p>{{ texts().consent.ollamaQuestion }}</p>
          <p class="text-muted-foreground">
            {{ texts().consent.ollamaDetail }}
          </p>
          <div class="flex flex-wrap justify-end gap-2 pt-2">
            <button
              appButton
              type="button"
              [disabled]="health.llmEngineInstallStarting()"
              (click)="health.cancelLLMEngineInstallConsent()"
            >
              {{ texts().consent.cancel }}
            </button>
            <button
              appButton
              variant="main"
              type="button"
              icon="lucideDownload"
              [busy]="health.llmEngineInstallStarting()"
              (click)="health.confirmLLMEngineInstallation()"
            >
              {{ texts().consent.install }}
            </button>
          </div>
        </div>
      </hlm-dialog-content>
    </hlm-dialog>
  `,
})
export class RuntimeConsentDialogsComponent {
  protected readonly texts = injectTexts(RUNTIME_TEXTS);
  protected readonly desktopRuntime = inject(DesktopRuntimeStore);
  protected readonly health = inject(HealthStore);
}
