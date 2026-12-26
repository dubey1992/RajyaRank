import { activeMinutes, parentSees, type Span } from './parent-progress.util';

const at = (time: string) => new Date(`2027-01-10T${time}:00Z`);
const from = at('00:00');

describe('activeMinutes', () => {
  it.each<[string, Span[], number]>([
    ['nothing done', [], 0],
    ['one question counts as a minute', [[at('10:00'), at('10:00')]], 1],
    ['things done close together count as studying in between', [[at('10:00'), at('10:00')], [at('10:08'), at('10:08')], [at('10:15'), at('10:15')]], 15],
    ['a long break does not', [[at('10:00'), at('10:05')], [at('12:00'), at('12:10')]], 15],
    ['the same time isn’t counted twice', [[at('10:00'), at('10:30')], [at('10:10'), at('10:20')]], 30],
    ['a test left open counts for 3 hours at most', [[at('08:00'), at('20:00')]], 180],
    ['only what is after the start of the week', [[new Date('2027-01-09T23:50:00Z'), at('00:10')]], 10],
  ])('%s', (_name, spans, minutes) => expect(activeMinutes(spans, from)).toBe(minutes));
});

describe('parentSees', () => {
  const course = (classLevel: number) => ({ classLevel: null, targetExam: { courses: [{ classLevel }] } });
  it.each([
    ['UKG', { classLevel: 'UKG', targetExam: null }, 'CHATS'],
    ['Class 5', { classLevel: '5', targetExam: null }, 'CHATS'],
    ['Class 6', { classLevel: '6', targetExam: null }, 'PROGRESS'],
    ['college', { classLevel: 'COLLEGE', targetExam: null }, 'PROGRESS'],
    ['Class 4 known only from the course', course(4), 'CHATS'],
    ['Class 7 known only from the course', course(7), 'PROGRESS'],
    ['class not known', { classLevel: null, targetExam: null }, 'PROGRESS'],
  ])('%s', (_name, profile, sees) => expect(parentSees(profile)).toBe(sees));
});
