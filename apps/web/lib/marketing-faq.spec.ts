import assert from 'node:assert/strict';
import { test } from 'node:test';
import { siteFaqs } from './marketing-faq';
import type { SiteFacts } from './site';

/** A fully-off baseline so each test only has to say what it turns on. */
const BASE: SiteFacts = {
  tutorLive: false,
  staffAssistantLive: false,
  expertDoubtsLive: false,
  askByPhoto: false,
  askByVoice: false,
  parentConfirms: false,
  parentPays: false,
  batchConsent: false,
  schoolClasses: false,
  mySubjectsLive: false,
  syllabusPhotoLive: false,
  topicLessonsLive: false,
  parentLinkLive: false,
  onePlanList: false,
  selfLearning: false,
  aiTestsLive: false,
  newStudentsWait: false,
  plans: [],
  institute: null,
};

const syllabusAnswer = (facts: SiteFacts, hi: boolean) => siteFaqs(facts, hi).find((f) => f.id === 'syllabus-photo')!.a;

test('the syllabus-photo FAQ says "coming soon" when a photo can\'t reach the tutor', () => {
  for (const facts of [BASE, { ...BASE, topicLessonsLive: true }]) {
    for (const hi of [false, true]) {
      const a = syllabusAnswer(facts, hi);
      assert.match(a, hi ? /अभी नहीं/ : /Not yet/);
      assert.doesNotMatch(a, hi ? /हाँ/ : /Yes/);
    }
  }
});

test('it promises examples and practice only once topic lessons are live too', () => {
  for (const hi of [false, true]) {
    const a = syllabusAnswer({ ...BASE, syllabusPhotoLive: true }, hi);
    assert.match(a, hi ? /हाँ/ : /Yes/);
    assert.doesNotMatch(a, hi ? /उदाहरण और अभ्यास/ : /examples and practice/);
  }
});

test('it says "Yes" with the full promise once both switches are live', () => {
  for (const hi of [false, true]) {
    const a = syllabusAnswer({ ...BASE, syllabusPhotoLive: true, topicLessonsLive: true }, hi);
    assert.match(a, hi ? /हाँ/ : /Yes/);
    assert.match(a, hi ? /उदाहरण और अभ्यास/ : /examples and practice/);
  }
});

test('a photo can never be promised while the tutor itself is off, even if My subjects and topic sessions are on', () => {
  // tutorLive stays false: site.ts must AND it into syllabusPhotoLive/topicLessonsLive,
  // not read the my_subjects/topic_sessions switches on their own.
  const a = syllabusAnswer({ ...BASE, mySubjectsLive: true }, false);
  assert.match(a, /Not yet/);
});
