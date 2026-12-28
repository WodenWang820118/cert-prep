import type { Route } from '@angular/router';
import type { PageTitleKey } from '../domain';
import { BackendRuntimeReadyGuard } from './runtime-ready.guard';

/** A route whose title is one of the texts' page titles (`PageTitleStrategy`). */
type AppRoute = Route & { readonly title?: PageTitleKey };

export const SETTINGS_PATH = '/settings';
export const CAPTURE_PATH = '/sources/capture';

export const appRoutes: AppRoute[] = [
  { path: '', pathMatch: 'full', redirectTo: 'practice' },
  {
    path: 'sources',
    pathMatch: 'full',
    canActivate: [BackendRuntimeReadyGuard],
    loadComponent: () => import('./sources.page').then((m) => m.SourcesPage),
    title: 'sources',
  },
  {
    path: 'sources/capture',
    loadComponent: () =>
      import('../../capture/feature').then((m) => m.CaptureWorkbenchPage),
    title: 'capture',
  },
  {
    path: 'practice',
    canActivate: [BackendRuntimeReadyGuard],
    loadComponent: () =>
      import('../../practice/feature').then((m) => m.PracticePage),
    title: 'practice',
  },
  {
    path: 'mistakes',
    pathMatch: 'full',
    canActivate: [BackendRuntimeReadyGuard],
    loadComponent: () =>
      import('../../practice/feature').then((m) => m.WrongAnswerRetryPage),
    title: 'wrongAnswerRetry',
  },
  {
    path: 'mistakes/summary',
    canActivate: [BackendRuntimeReadyGuard],
    loadComponent: () =>
      import('../../practice/feature').then((m) => m.WrongAnswerSummaryPage),
    title: 'wrongAnswerSummary',
  },
  {
    path: 'settings',
    loadComponent: () => import('./settings.page').then((m) => m.SettingsPage),
    title: 'settings',
  },
  { path: '**', redirectTo: 'practice' },
];
