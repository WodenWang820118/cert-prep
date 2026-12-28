import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
} from '@angular/core';
import { DesktopRuntimeStore } from '../data';
import { DesktopRuntimeViewService } from '../data';
import { RUNTIME_TEXTS } from '../domain';
import { injectTexts } from '../../core/domain';
import { AppIconComponent, ButtonComponent } from '../../core/ui';
import { HlmProgressImports } from '@spartan-ng/helm/progress';

/**
 * Shell strip for the one-time runtime refresh after an app update. In
 * the desktop shell the live region is always present, so screen readers
 * announce each phase; the browser build has no runtime updates.
 */
@Component({
  selector: 'app-runtime-update-notice',
  imports: [AppIconComponent, ButtonComponent, HlmProgressImports],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (desktopRuntime.isDesktop()) {
      <div role="status" aria-live="polite" aria-atomic="true">
        @if (notice(); as notice) {
          <section
            class="workbench-message-strip"
            [class.is-error]="notice.phase === 'failed'"
            data-testid="runtime-update-notice"
            [attr.data-phase]="notice.phase"
          >
            <app-icon
              [name]="
                notice.phase === 'failed'
                  ? 'lucideCircleAlert'
                  : 'lucideCircleCheck'
              "
              [busy]="notice.phase === 'applying'"
            />
            <span>{{ message() }}</span>
            @if (notice.phase === 'applying' && notice.total > 0) {
              <hlm-progress
                class="max-w-45"
                [max]="notice.total"
                [value]="notice.completed"
                [attr.aria-label]="texts().update.progress"
              >
                <hlm-progress-indicator />
              </hlm-progress>
              @if (notice.total > 1) {
                <span>{{ texts().update.completed(notice.completed, notice.total) }}</span>
              }
            }
            @if (notice.phase === 'failed') {
              <button
                appButton
                type="button"
                size="icon"
                icon="lucideX"
                [attr.aria-label]="texts().update.dismiss"
                (click)="desktopRuntime.dismissRuntimeUpdate()"
              ></button>
            }
          </section>
        }
      </div>
    }
  `,
})
export class RuntimeUpdateNoticeComponent {
  protected readonly desktopRuntime = inject(DesktopRuntimeStore);
  private readonly view = inject(DesktopRuntimeViewService);
  protected readonly texts = injectTexts(RUNTIME_TEXTS);
  protected readonly notice = this.desktopRuntime.runtimeUpdate;
  protected readonly message = computed(() => {
    const notice = this.notice();
    return notice === null ? '' : this.view.runtimeUpdateMessage(notice);
  });
}
