import { Component, inject, ChangeDetectionStrategy } from '@angular/core';
import { DesktopRuntimeStore } from '../data';
import { HealthStore } from '../data';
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
      >
        <hlm-dialog-header
          ><h3 hlmDialogTitle class="pe-10">
            Install Python backend runtime
          </h3></hlm-dialog-header
        >
        <div class="grid gap-3">
          <p>Download the packaged Python backend runtime?</p>
          <p class="text-muted-foreground">
            The app verifies the downloaded runtime before it is extracted under
            your user app data.
          </p>
          <div class="flex flex-wrap justify-end gap-2 pt-2">
            <button
              appButton
              type="button"
              [disabled]="desktopRuntime.installStarting()"
              (click)="desktopRuntime.cancelInstallConsent()"
            >
              Cancel
            </button>
            <button
              appButton
              variant="main"
              type="button"
              icon="lucideDownload"
              [busy]="desktopRuntime.installStarting()"
              (click)="desktopRuntime.confirmPythonRuntimeInstallation()"
            >
              Install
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
      >
        <hlm-dialog-header
          ><h3 hlmDialogTitle class="pe-10">Download reasoning model</h3></hlm-dialog-header
        >
        <div class="grid gap-3">
          <p>
            Download {{ health.configuredModelName() }} with
            {{ health.llmProviderLabel() }}?
          </p>
          <p class="text-muted-foreground">
            This starts a background download and can take several minutes on a
            slower connection.
          </p>
          <div class="flex flex-wrap justify-end gap-2 pt-2">
            <button
              appButton
              type="button"
              [disabled]="health.modelDownloadStarting()"
              (click)="health.cancelModelDownloadConsent()"
            >
              Cancel
            </button>
            <button
              appButton
              variant="main"
              type="button"
              icon="lucideDownload"
              [busy]="health.modelDownloadStarting()"
              (click)="health.confirmModelDownload()"
            >
              Download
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
      >
        <hlm-dialog-header
          ><h3 hlmDialogTitle class="pe-10">Install Ollama</h3></hlm-dialog-header
        >
        <div class="grid gap-3">
          <p>Install Ollama for local AI generation?</p>
          <p class="text-muted-foreground">
            This starts the official Windows installer. Return here and refresh
            the status if Windows asks for confirmation.
          </p>
          <div class="flex flex-wrap justify-end gap-2 pt-2">
            <button
              appButton
              type="button"
              [disabled]="health.llmEngineInstallStarting()"
              (click)="health.cancelLLMEngineInstallConsent()"
            >
              Cancel
            </button>
            <button
              appButton
              variant="main"
              type="button"
              icon="lucideDownload"
              [busy]="health.llmEngineInstallStarting()"
              (click)="health.confirmLLMEngineInstallation()"
            >
              Install
            </button>
          </div>
        </div>
      </hlm-dialog-content>
    </hlm-dialog>
  `,
})
export class RuntimeConsentDialogsComponent {
  protected readonly desktopRuntime = inject(DesktopRuntimeStore);
  protected readonly health = inject(HealthStore);
}
