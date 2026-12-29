import { untracked } from '@angular/core';
import type { CertPrepHttpResource } from '../domain';

/**
 * Asks for a resource because of something that has just changed. An answer on
 * its way may be from before the change. `reload` alone would wait for it and
 * do nothing, so it is dropped first.
 */
export function askAnew<T>(resource: CertPrepHttpResource<T>): void {
  untracked(() => {
    if (resource.isLoading()) {
      resource.set(resource.value());
    }
    resource.reload();
  });
}
