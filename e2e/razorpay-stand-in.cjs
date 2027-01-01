// Load into a LOCAL API with `node -r`: answers every call to Razorpay from
// memory, so nothing reaches the real service. Read or steer it on port 4555.
const http = require('node:http');
const realFetch = globalThis.fetch;
const state = { created: [], cancelled: [], orders: [], links: [], customers: 0, failCancel: false };
let n = Date.now();
const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (url, init = {}) => {
  const { hostname, pathname } = new URL(typeof url === 'string' ? url : url.url ?? url.href);
  if (!hostname.endsWith('razorpay.com')) return realFetch(url, init);
  if (pathname === '/v1/plans') return reply(200, { id: `plan_t${++n}` });
  if (pathname === '/v1/subscriptions') {
    const id = `sub_t${++n}`;
    state.created.push({ id, ...JSON.parse(init.body) });
    return reply(200, { id, short_url: 'https://example.com/pay' });
  }
  if (pathname === '/v1/orders') {
    const id = `order_t${++n}`;
    state.orders.push({ id, ...JSON.parse(init.body) });
    return reply(200, { id });
  }
  if (pathname === '/v1/payment_links') {
    const id = `plink_t${++n}`;
    state.links.push({ id, ...JSON.parse(init.body) });
    return reply(200, { id, short_url: `https://example.com/${id}`, status: 'created' });
  }
  if (/^\/v1\/payment_links\/\w+\/cancel$/.test(pathname)) {
    state.cancelled.push(pathname.split('/')[3]);
    return reply(200, { id: pathname.split('/')[3], status: 'cancelled' });
  }
  if (pathname === '/v1/customers') return reply(200, { id: `cust_t${++state.customers}` });
  if (/^\/v1\/payments\/\w+$/.test(pathname)) return reply(200, { id: pathname.split('/').pop() });
  const cancel = pathname.match(/^\/v1\/subscriptions\/(\w+)\/cancel$/);
  if (cancel && !state.failCancel) {
    state.cancelled.push(cancel[1]);
    return reply(200, { id: cancel[1], status: 'cancelled' });
  }
  return reply(400, { error: { description: 'stand-in: refused' } });
};
http.createServer((req, res) => {
  if (req.url === '/fail') state.failCancel = true;
  if (req.url === '/ok') state.failCancel = false;
  res.end(JSON.stringify(state));
}).on('error', () => {}).listen(4555, '127.0.0.1');
