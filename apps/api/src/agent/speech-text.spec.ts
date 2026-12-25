import { fixBrandName, speechPieces } from '@rajyarank/contracts';

it.each([
  ['open rajya rank', 'open RajyaRank'],
  ['Hey Rajya Rank help me', 'Hey RajyaRank help me'],
  ['RAJ RANK tutor', 'RajyaRank tutor'],
  ['rajyaranked', 'RajyaRank'],
  ['RajyaRank', 'RajyaRank'],
  // These are about something else.
  ['what is my rank', 'what is my rank'],
  ['maharaj ranking', 'maharaj ranking'],
  ['मेरी राज्य रैंक क्या है', 'मेरी राज्य रैंक क्या है'],
])('hears "%s" as "%s"', (heard, text) => expect(fixBrandName(heard)).toBe(text));

it('reads a reply out without its signs and links, and says the name', () => {
  expect(speechPieces('## Step 1\n\n- **RajyaRank** says 6 × 7 = 42.\n\n| Part | Value |\n|---|---|\n| x | 4² |\n\nSee [UPSC](https://upsc.gov.in) or https://ssc.gov.in/a')).toEqual({
    language: 'en',
    pieces: ['Step 1', 'Raajya Rank says 6 times 7 = 42.', 'Part , Value', 'x , 4 squared', 'See UPSC or'],
  });
});

it('reads Hindi in a Hindi voice, in short pieces', () => {
  const { language, pieces } = speechPieces(`RajyaRank में स्वागत है। ${'लंबा वाक्य '.repeat(60)}`);
  expect(language).toBe('hi');
  expect(pieces[0]).toBe('राज्य रैंक में स्वागत है।');
  expect(Math.max(...pieces.map((p) => p.length))).toBeLessThanOrEqual(180);
  expect(pieces.slice(1).join(' ')).toBe('लंबा वाक्य '.repeat(60).trim());
});
