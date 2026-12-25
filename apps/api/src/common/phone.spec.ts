import { displayPhone, normalisePhone, PHONE_COUNTRIES, phoneError, typedPhone } from '@rajyarank/contracts';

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

  it('has lengths that fit each country’s own rule', () => {
    for (const c of PHONE_COUNTRIES) {
      expect([c.code, phoneError(c.dial, c.example)]).toEqual([c.code, null]);
      expect([c.code, phoneError(c.dial, c.example.replace(/\D/g, '').slice(0, c.digits[0] - 1))]).toEqual([c.code, 'phoneDigits']);
    }
  });

  it.each([
    ['91', '98a76-5 43210', '91', '9876543210'],
    ['91', '98765432109', '91', '9876543210'],
    ['91', '919876543210', '91', '9876543210'],
    ['971', '5012345678', '971', '501234567'],
    ['971', '050 123 4567', '971', '501234567'],
    ['91', '+971 50 123 4567', '971', '501234567'],
    ['91', '0091 98765 43210', '91', '9876543210'],
    ['91', '091 98765 43210', '91', '9876543210'],
    ['971', '00971 50 123 4567', '971', '501234567'],
    ['91', '00971 50 123 4567', '971', '501234567'],
    ['91', '+91 098765 43210', '91', '9876543210'],
    ['91', 'abc', '91', ''],
    ['', '+49 1512 345', '', '491512345'],
  ])('a field on +%s given "%s" holds +%s %s', (dial, raw, wantDial, phone) => expect(typedPhone(dial, raw)).toEqual({ dial: wantDial, phone }));

  it('shows the country code', () => {
    expect(displayPhone('9876543210')).toBe('+91 9876543210');
    expect(displayPhone('+971501234567')).toBe('+971501234567');
  });
});
