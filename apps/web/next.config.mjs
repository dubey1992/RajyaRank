import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Content-Security-Policy is set per-request (with a nonce) in middleware.ts,
// so it is intentionally NOT declared here — a second static CSP header would
// conflict with the nonce policy. The remaining headers are safe as static.
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  // The microphone is for voice typing on My subjects. The browser still asks.
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  output: 'standalone',
  // Turns off /_next/image, which has known remote code execution holes
  // (GHSA-2xp9-vwfh-vxw4, GHSA-2464-fhr4-w9xw). Pictures are sent as they are.
  images: { unoptimized: true },
  // pnpm hoists/symlinks packages into the workspace root's node_modules;
  // without this, Next's standalone-output file tracer roots itself at
  // apps/web and misses those symlinked deps (e.g. `next` itself is absent
  // from the traced output on Amplify's monorepo builds).
  experimental: { outputFileTracingRoot: path.join(__dirname, '../../') },
  transpilePackages: ['@rajyarank/ui', '@rajyarank/i18n', '@rajyarank/contracts'],
  async headers() {
    const noindex = [{ key: 'X-Robots-Tag', value: 'noindex' }];
    return [
      { source: '/:path*', headers: securityHeaders },
      // Google reported the news feed and the font files as pages it couldn't
      // index. They aren't pages (SEO-03).
      { source: '/:locale(hi|en)/feed.xml', headers: noindex },
      { source: '/_next/static/media/:file*', headers: noindex },
    ];
  },
  // Two "mock test mistakes" blog posts split search impressions for the
  // same topic (SEO-02); the second was folded into
  // why-you-keep-making-same-mistakes-mock-tests and unpublished, so its old
  // addresses need a permanent redirect rather than a 404.
  async redirects() {
    return [
      // An old address Google still asks for (SEO-03).
      { source: '/demo', destination: '/en/request-demo', permanent: true },
      { source: '/:locale(hi|en)/demo', destination: '/:locale/request-demo', permanent: true },
      {
        source: '/hi/blog/why-you-keep-repeating-the-same-mock-test-mistakes',
        destination: '/hi/blog/why-you-keep-making-same-mistakes-mock-tests',
        permanent: true,
      },
      {
        source: '/en/blog/why-you-keep-repeating-the-same-mock-test-mistakes',
        destination: '/en/blog/why-you-keep-making-same-mistakes-mock-tests',
        permanent: true,
      },
    ];
  },
};
export default nextConfig;
