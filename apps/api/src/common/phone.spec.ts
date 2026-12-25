import { displayPhone, normalisePhone, PHONE_COUNTRIES } from '@rajyarank/contracts';

describe('phone numbers', () => {
  it.each([
    ['98765 43210', '9876543210'],
    ['+91 98765-43210', '9876543210'],
    ['+91 09876543210', '9876543210'],
    ['+971 50 123 4567', '+971501234567'],
    ['+971 050 123 4567', '+971501234567'],
    ['+1 (201) 555-0123', '+12015550123'],
    ['+49 1512 3456789', '+4915123456789'], // not on the list
  ])('%s is saved as %s', (raw, want) => expect(normalisePhone(raw)).toBe(want));

  it.each(['', '12345', '1234567890', '971501234567', '+971 40 123 4567', '+91 12345 67890', '+0123456789', '+44 20 7946 0958', 'abc'])('%s is refused', (raw) =>
    expect(normalisePhone(raw)).toBeNull());

  it('accepts its own example for every country', () => {
    for (const c of PHONE_COUNTRIES) expect([c.code, normalisePhone(`+${c.dial} ${c.example}`)]).toEqual([c.code, expect.any(String)]);
  });

  it('shows the country code', () => {
    expect(displayPhone('9876543210')).toBe('+91 9876543210');
    expect(displayPhone('+971501234567')).toBe('+971501234567');
  });
});
