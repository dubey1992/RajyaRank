import { matchAnswerKey, plainNumber } from './paper-answer-key';

it.each([
  ['Q.1', '1'], ['1.', '1'], ['Q. No. 12', '12'], ['Qno 7', '7'], ['Question 3)', '3'], ['प्रश्न १', '1'], ['1(a)', '1a'], ['1 (A)', '1a'], ['1.1', '1.1'], ['11', '11'],
])('%s is %s', (printed, plain) => expect(plainNumber(printed)).toBe(plain));

it('the same text wins over a looser match', () => {
  const { keyFor, keyOnly } = matchAnswerKey(['1', 'Q.1'], { '1': 'A', 'Q.1': 'B' });
  expect(Object.fromEntries(keyFor)).toEqual({ '1': 'A', 'Q.1': 'B' });
  expect(keyOnly).toEqual([]);
});

it('never guesses when two questions share a plain number', () => {
  const { keyFor, keyOnly } = matchAnswerKey(['Q.1', '1)'], { '1': 'A' });
  expect(keyFor.size).toBe(0);
  expect(keyOnly).toEqual(['1']);
});
