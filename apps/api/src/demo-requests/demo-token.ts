import { createHmac } from 'node:crypto';
import { safeEqualHex } from '../common/crypto.util';

/** Long enough to finish step 2, short enough that a leaked token is no use. */
export const DEMO_TOKEN_TTL_MS = 30 * 60_000;

/** Its own prefix, so this can never pass as a sign-in token, which is signed
 *  with the same secret in another format. */
const mac = (payload: string, secret: string) => createHmac('sha256', secret).update(`demo-request-update:v1:${payload}`).digest('hex');

/** Lets whoever sent a demo request add to that one request for a while. */
export function signDemoToken(id: string, secret: string, now = Date.now()): string {
  const payload = `${id}.${now + DEMO_TOKEN_TTL_MS}`;
  return `${payload}.${mac(payload, secret)}`;
}

export type DemoTokenResult = { status: 'ok'; id: string } | { status: 'invalid' | 'expired' };
export function readDemoToken(token: string, secret: string, now = Date.now()): DemoTokenResult {
  const [id, expires, signature, ...rest] = token.split('.');
  if (!id || !expires || !signature || rest.length || !safeEqualHex(signature, mac(`${id}.${expires}`, secret))) return { status: 'invalid' };
  return Number(expires) > now ? { status: 'ok', id } : { status: 'expired' };
}
