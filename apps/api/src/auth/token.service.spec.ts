import { JwtService } from '@nestjs/jwt';
import type { ApiEnv } from '@rajyarank/config/env';
import { TokenService, type AccessClaims } from './token.service';

const secret = 'x'.repeat(40);
const jwt = new JwtService({});
const tokens = new TokenService(jwt, { JWT_ACCESS_SECRET: secret, ACCESS_TOKEN_TTL: 600 } as unknown as ApiEnv);
const claims: AccessClaims = { sub: 'u1', kind: 'STAFF', sid: 's1', aud: 'admin', assurance: 'AAL1' };

describe('TokenService', () => {
  it.each([
    claims,
    { ...claims, assurance: 'AAL2' as const },
    { ...claims, kind: 'STUDENT' as const, aud: 'student' as const },
  ])('accepts a real access token %#', (c) => {
    expect(tokens.verifyAccess(tokens.signAccess(c))).toMatchObject(c);
  });

  it('does not accept the token issued before the second login step as a session', () => {
    expect(() => tokens.verifyAccess(tokens.signMfaChallenge('u1', true))).toThrow('Not an access token');
  });

  it('does not accept a course preview link as a session', () => {
    expect(() => tokens.verifyAccess(tokens.signCoursePreview('c1', 'u1'))).toThrow('Not an access token');
  });

  it('rejects a token with a purpose even when every session claim is present', () => {
    expect(() => tokens.verifyAccess(jwt.sign({ ...claims, purpose: 'new' }, { secret }))).toThrow();
  });

  it.each(['sub', 'sid', 'aud', 'assurance'] as const)('rejects a token without %s', (key) => {
    const partial: Partial<AccessClaims> = { ...claims };
    delete partial[key];
    expect(() => tokens.verifyAccess(jwt.sign(partial, { secret }))).toThrow('Not an access token');
  });

  it('still uses the special tokens for their own jobs, and only those', () => {
    const mfa = tokens.signMfaChallenge('u1', true);
    const preview = tokens.signCoursePreview('c1', 'u1');
    expect(tokens.verifyMfaChallenge(mfa)).toEqual({ sub: 'u1', remember: true });
    expect(tokens.verifyCoursePreview(preview)).toEqual({ courseId: 'c1', issuedBy: 'u1' });
    expect(() => tokens.verifyMfaChallenge(preview)).toThrow();
    expect(() => tokens.verifyMfaChallenge(tokens.signAccess(claims))).toThrow();
    expect(() => tokens.verifyCoursePreview(mfa)).toThrow();
  });
});
