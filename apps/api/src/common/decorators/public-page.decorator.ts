import { SetMetadata } from '@nestjs/common';

export const PUBLIC_PAGE_KEY = 'publicPage';

/** Marks a read that the website makes for visitors who aren't signed in. The
 *  website's server asks for all of them from a few addresses, as does a search
 *  engine, so they get a higher limit (see VisitorThrottlerGuard).
 *
 *  Only for content anyone may read (or `/auth/me`, which tells a visitor who
 *  isn't signed in just that). Never for a search, for a form, or where
 *  the address carries a code or token that somebody could try to guess. */
export const PublicPage = () => SetMetadata(PUBLIC_PAGE_KEY, true);
