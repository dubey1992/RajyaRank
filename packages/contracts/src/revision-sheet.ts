/** AU-07: notes, flashcards and a one-page revision sheet made from one
 *  topic session's own Learn content, once written kept for revision — see
 *  TopicRevisionSheet and revision-sheet.service.ts. */
export interface RevisionSheetView {
  id: string;
  topicSessionId: string;
  locale: 'hi' | 'en';
  notes: string;
  flashcards: { front: string; back: string }[];
  onePage: string;
  createdAt: string;
}

/** One entry on the student's Revision page — which topic, not the sheet's
 *  own content (fetched in full only when opened). */
export interface RevisionSheetSummary {
  id: string;
  topicSessionId: string;
  locale: 'hi' | 'en';
  title: string;
  topic: { customTopicId?: string; topicId?: string };
  createdAt: string;
}
