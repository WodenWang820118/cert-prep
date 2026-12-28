import type { Route } from '@angular/router';
import type { PageTitleKey } from '../domain';
import { BackendRuntimeReadyGuard } from './runtime-ready.guard';

/** A route whose title is one of the texts' page titles (`PageTitleStrategy`). */
type AppRoute = Route & { readonly title?: PageTitleKey };

export const appRoutes: AppRoute[] = [
  { path: '', pathMatch: 'full', redirectTo: 'questions' },
  {
    path: 'capture',
    loadComponent: () =>
      import('../../capture/feature').then((m) => m.CaptureWorkbenchPage),
    title: 'capture',
  },
  {
    path: 'questions',
    canActivate: [BackendRuntimeReadyGuard],
    loadComponent: () =>
      import('./questions.page').then((m) => m.QuestionsPage),
    title: 'questions',
  },
  {
    path: 'whole-source',
    canActivate: [BackendRuntimeReadyGuard],
    loadComponent: () =>
      import('../../practice/feature').then(
        (m) => m.WholeSourcePage,
      ),
    title: 'wholeSource',
  },
  {
    path: 'random-draw',
    canActivate: [BackendRuntimeReadyGuard],
    loadComponent: () =>
      import('../../practice/feature').then(
        (m) => m.RandomDrawPage,
      ),
    title: 'randomDraw',
  },
  {
    path: 'wrong-answers/summary',
    canActivate: [BackendRuntimeReadyGuard],
    loadComponent: () =>
      import('../../practice/feature').then(
        (m) => m.WrongAnswerSummaryPage,
      ),
    title: 'wrongAnswerSummary',
  },
  {
    path: 'runtime',
    loadComponent: () =>
      import('../../runtime/feature').then(
        (m) => m.RuntimeManagerPage,
      ),
    title: 'runtime',
  },
  {
    path: 'wrong-answer-retry',
    canActivate: [BackendRuntimeReadyGuard],
    loadComponent: () =>
      import('../../practice/feature').then(
        (m) => m.WrongAnswerRetryPage,
      ),
    title: 'wrongAnswerRetry',
  },
  { path: '**', redirectTo: 'questions' },
];
