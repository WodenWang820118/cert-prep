import type { StudyNavigationGroup } from './app.contracts';

/**
 * Maximum number of readiness polls for the native 60-second backend window.
 */
export const BACKEND_READINESS_POLL_LIMIT = 130;

export const STUDY_NAVIGATION_GROUPS: readonly StudyNavigationGroup[] = [
  {
    id: 'build',
    pages: [
      { id: 'questions', icon: 'lucideWrench', path: '/questions' },
      { id: 'capture', icon: 'lucideBox', path: '/capture' },
    ],
  },
  {
    id: 'practice',
    pages: [
      { id: 'wholeSource', icon: 'lucideFileCheck', path: '/whole-source' },
      { id: 'randomDraw', icon: 'lucideRefreshCcw', path: '/random-draw' },
    ],
  },
  {
    id: 'review',
    pages: [
      {
        id: 'wrongAnswerSummary',
        icon: 'lucideChartColumn',
        path: '/wrong-answers/summary',
      },
      {
        id: 'wrongAnswerRetry',
        icon: 'lucideHistory',
        path: '/wrong-answer-retry',
      },
    ],
  },
];
