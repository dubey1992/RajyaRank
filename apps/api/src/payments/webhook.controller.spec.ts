import { createHmac } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PaymentsService } from './payments.service';
import { WebhookController } from './webhook.controller';

const handleWebhook = jest.fn(async () => ({ ok: true }));
async function server(rawBody: boolean) {
  const moduleRef = await Test.createTestingModule({
    controllers: [WebhookController],
    providers: [{ provide: PaymentsService, useValue: { handleWebhook } }],
  }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ rawBody, logger: false });
  await app.init();
  return app;
}
// Spacing and key order that JSON.stringify would not give back.
const sent = '{ "event":"order.paid",  "amount": 1.0 }';
const signature = createHmac('sha256', 's').update(sent).digest('hex');
const post = (app: NestExpressApplication) =>
  request(app.getHttpServer()).post('/webhooks/razorpay').set('content-type', 'application/json').set('x-razorpay-signature', signature).send(sent);

beforeEach(() => handleWebhook.mockClear());

it('checks the exact bytes Razorpay sent', async () => {
  const app = await server(true);
  await post(app).set('x-razorpay-event-id', 'evt_1').expect(201);
  expect(handleWebhook).toHaveBeenCalledWith(sent, signature, 'evt_1');
  await app.close();
});

it('refuses the message when those bytes are missing, instead of rebuilding them', async () => {
  const app = await server(false);
  expect((await post(app)).status).toBeGreaterThanOrEqual(400);
  expect(handleWebhook).not.toHaveBeenCalled();
  await app.close();
});
