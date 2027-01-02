/** The website's pages for everyone: the public site, the parents' pages and
 *  signing in. A student whose account isn't open yet can still read these. */
const OPEN_SECTIONS = [
  'waiting',
  'login', 'signup', 'forgot-password',
  'ai-tutor', 'blog', 'contact', 'content', 'courses', 'current-affairs', 'exams', 'faq', 'pricing', 'request-demo', 'search',
  'privacy', 'refund', 'terms',
  'pay', 'parent-consent', 'parent-progress', 'my-family',
  'feature-paused', 'maintenance',
];

/** Any page not listed above is closed, so a new page is closed until someone
 *  decides. `approval.spec.ts` fails until they do. */
export function opensWhileWaiting(pathname: string): boolean {
  const [, , section] = pathname.split('/');
  return !section || OPEN_SECTIONS.includes(section);
}

/** Where a student whose account isn't open yet goes instead of `pathname`, or
 *  null to stay. Without the path (middleware.ts sets it) they stay: the API
 *  refuses them anyway, and guessing could send them round in circles. */
export function waitingPageFor(pathname: string | null): string | null {
  if (!pathname || opensWhileWaiting(pathname)) return null;
  return `/${pathname.split('/')[1] === 'hi' ? 'hi' : 'en'}/waiting`;
}
