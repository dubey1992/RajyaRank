import { hasPersonalNumber } from './personal-number';

it.each([
  'Find the next term: 2 4 8 16 32 64 128 ?',
  'Find 1200000 - 345000',
  'Mean of 12 15 18 21 24',
  'Subtract: 98765 - 43210',
  'Rainfall in 2010 2011 2012 was equal',
  'Between 2010-2011 and 2011-2012',
  '१२ १५ १८ २१ २४ का औसत',
  'Complete: 2000 3000 4000 5000 ?',
])('keeps a question: %s', (text) => expect(hasPersonalNumber(text)).toBe(false));

it.each([
  'Call 9876543210', 'Call 98765 43210', 'Call +91-98765-43210', 'Call 987 654 3210', 'Call +91 9876 543 210',
  'Aadhaar 2345 6789 0123', 'Aadhaar 2345-6789-0123', 'Roll ९८७६५४३२१०', 'फ़ोन ९८७६५ ४३२१०', 'Phone 09876543210',
])('finds a personal number: %s', (text) => expect(hasPersonalNumber(text)).toBe(true));
