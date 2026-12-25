import type { OpenTopicSession } from '@rajyarank/contracts';

export type TopicRef = Pick<OpenTopicSession, 'customTopicId' | 'topicId'>;

/** Where a topic's session (OL-05) opens. Used by server pages and client components. */
export const topicHref = (locale: string, t: TopicRef) =>
  `/${locale}/self-learning/session?${t.customTopicId ? `own=${t.customTopicId}` : `topic=${encodeURIComponent(t.topicId!)}`}`;
