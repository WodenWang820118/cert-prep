import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import type { RuntimeStatusSectionView } from '../domain';
import { HlmBadge } from '@spartan-ng/helm/badge';

@Component({
  selector: 'app-runtime-status-row',
  imports: [HlmBadge],
  host: { class: 'block border-border py-4 not-last:border-b' },
  template: `
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="runtime-status-row-copy min-w-0 flex-1 basis-60">
        <h3>{{ section.title }}</h3>
        <p class="text-muted-foreground">
          {{ section.detail }}
        </p>
      </div>
      <span hlmBadge class="inline-block first-letter:uppercase" [variant]="section.tone">{{ section.statusLabel }}</span>
      <div class="flex flex-wrap justify-end gap-2 empty:hidden">
        <ng-content select="[actions]" />
      </div>
    </div>
    <ng-content select="[progress]" />
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class RuntimeStatusRowComponent {
  @Input({ required: true }) section!: RuntimeStatusSectionView;
}
