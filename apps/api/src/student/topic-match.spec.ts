import { findMatch, nameKey, ownTopicKey } from './topic-match';

const topic = (id: string, nameEn: string, nameHi: string, subject = 'Mathematics', lessonId?: string) => ({
  id, nameEn, nameHi, chapter: { subject: { nameEn: subject, nameHi: 'गणित' } }, lessons: lessonId ? [{ id: lessonId }] : [],
});

describe('nameKey', () => {
  it.each([
    ['Chapter 3: Fractions', 'fraction'],
    ['3. Fractions', 'Fraction'],
    ['3.1 The fractions', 'fraction'],
    ['अध्याय 2 - भिन्न', 'भिन्न'],
    ['Addition and Subtraction', 'Subtraction & Addition'],
    ['  Whole   Numbers ', 'whole numbers'],
  ])('treats %s like %s', (a, b) => expect(nameKey(a)).toBe(nameKey(b)));

  it.each([
    ['2-digit addition', '3-digit addition'],
    ['Numbers up to 100', 'Numbers up to 1000'],
    ['Table of 7', 'Table of 8'],
    ['भिन्न', 'भाग'],
  ])('keeps %s apart from %s', (a, b) => expect(nameKey(a)).not.toBe(nameKey(b)));
});

describe('findMatch', () => {
  const topics = [topic('t1', 'Fractions', 'भिन्न', 'Mathematics', 'l1'), topic('t2', 'Light', 'प्रकाश', 'Science'), topic('t3', 'Light', 'प्रकाश', 'Physics')];

  it('links by the English or the Hindi name, with its lesson', () => {
    expect(findMatch(topics, 'Ch 2. fraction')).toEqual({ topicId: 't1', nameEn: 'Fractions', nameHi: 'भिन्न', lessonId: 'l1' });
    expect(findMatch(topics, 'भिन्न')?.topicId).toBe('t1');
  });
  it('needs the subject when two topics share a name, and otherwise links neither', () => {
    expect(findMatch(topics, 'Light')).toBeNull();
    expect(findMatch(topics, 'Light', 'science')?.topicId).toBe('t2');
    expect(findMatch(topics, 'Light', 'History')).toBeNull();
  });
  it('links nothing for a name that is only similar, or has no words', () => {
    expect(findMatch(topics, 'Equivalent fractions')).toBeNull();
    expect(findMatch(topics, '...')).toBeNull();
  });
});

it('ownTopicKey ignores case and spacing, but not the chapter', () => {
  expect(ownTopicKey({ subject: 'Maths', chapter: null, name: 'Big  Numbers' })).toBe(ownTopicKey({ subject: 'maths ', chapter: '', name: 'big numbers' }));
  expect(ownTopicKey({ subject: 'Maths', chapter: 'One', name: 'x' })).not.toBe(ownTopicKey({ subject: 'Maths', chapter: 'Two', name: 'x' }));
});
