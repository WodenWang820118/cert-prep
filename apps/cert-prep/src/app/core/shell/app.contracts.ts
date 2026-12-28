import type { PageTitleKey } from '../domain';
import type { AppIconName } from '../ui';

/** One route-backed page of the shell's navigation, named by its page title. */
interface StudyPageOption {
  readonly id: PageTitleKey;
  readonly icon: AppIconName;
  readonly path: string;
}

export interface StudyNavigationGroup {
  readonly id: 'build' | 'practice' | 'review';
  readonly pages: readonly StudyPageOption[];
}
