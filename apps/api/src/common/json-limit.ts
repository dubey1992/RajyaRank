import type { NestExpressApplication } from '@nestjs/platform-express';

/** Express allows 100 KB, and a 100-question paper in Hindi, sent back to be
 *  saved, is larger. */
export const JSON_BODY_LIMIT = '1mb';

/** Call before the app starts, or Nest adds its own parser first. The exact
 *  bytes stay on `req.rawBody` for the payment webhook. */
export function allowLongJson(app: NestExpressApplication): void {
  app.useBodyParser('json', { limit: JSON_BODY_LIMIT });
}
