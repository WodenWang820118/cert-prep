/** What an answer did to the review of its question, as the service names it. */
export type ReviewEffect =
  | 'new_mistake'
  | 'started_over'
  | 'counted'
  | 'cleared'
  | 'not_due'
  | 'choice_removed'
  | 'answer_seen';
