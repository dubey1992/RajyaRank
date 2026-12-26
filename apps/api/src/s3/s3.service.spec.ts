import { createHash, createHmac } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ApiEnv } from '@rajyarank/config/env';
import { S3Service } from './s3.service';

const SECRET = 'test-secret';
const hmac = (key: string | Buffer, text: string) => createHmac('sha256', key).update(text).digest();
const encode = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** Amazon's published check (Signature Version 4), run on the request as it
 *  arrived. The local file storage does not check signatures itself. */
function signatureIsValid(req: IncomingMessage): boolean {
  const url = new URL(req.url!, 'http://x');
  const q = url.searchParams;
  const given = q.get('X-Amz-Signature');
  const signed = q.get('X-Amz-SignedHeaders')!;
  const query = [...q].filter(([k]) => k !== 'X-Amz-Signature').map(([k, v]) => `${encode(k)}=${encode(v)}`).sort().join('&');
  const headers = signed.split(';').map((h) => `${h}:${String(req.headers[h] ?? '').trim()}\n`).join('');
  const canonical = [req.method, url.pathname, query, headers, signed, 'UNSIGNED-PAYLOAD'].join('\n');
  const [, day, region, service] = q.get('X-Amz-Credential')!.split('/');
  const toSign = ['AWS4-HMAC-SHA256', q.get('X-Amz-Date'), `${day}/${region}/${service}/aws4_request`, createHash('sha256').update(canonical).digest('hex')].join('\n');
  const key = hmac(hmac(hmac(hmac(`AWS4${SECRET}`, day!), region!), service!), 'aws4_request');
  return hmac(key, toSign).toString('hex') === given;
}

let storage: Server;
let s3: S3Service;
beforeAll(async () => {
  storage = createServer((req, res) => {
    req.resume().on('end', () => res.writeHead(signatureIsValid(req) ? 200 : 403).end());
  });
  await new Promise<void>((done) => storage.listen(0, '127.0.0.1', done));
  s3 = new S3Service({
    S3_BUCKET_PRIVATE: 'b', S3_REGION: 'ap-south-1', S3_ACCESS_KEY: 'test', S3_SECRET_KEY: SECRET,
    S3_ENDPOINT: `http://127.0.0.1:${(storage.address() as AddressInfo).port}`,
  } as unknown as ApiEnv);
});
afterAll(() => new Promise((done) => storage.close(done)));

it.each([
  ['the stated file', 1000, 'application/pdf', 200],
  ['a much larger file', 5_000_000, 'application/pdf', 403],
  ['one byte more', 1001, 'application/pdf', 403],
  ['another type', 1000, 'text/html', 403],
])('an upload link used for %s', async (_name, bytes, type, status) => {
  const url = await s3.presignPut('kyc/a/pan card (1).pdf', 'application/pdf', 1000);
  const res = await fetch(url, { method: 'PUT', headers: { 'content-type': type }, body: Buffer.alloc(bytes, 1) });
  expect(res.status).toBe(status);
});
