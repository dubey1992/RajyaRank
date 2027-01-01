import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** Charging a saved card without the customer needs the owner's decision
 *  first (UF-06). These are the ways Razorpay offers to do it. */
const CHARGES = [/\/payments\/create/, /\brecurring['"]?\s*:/, /\/subscription_registration|\/invoices\b.*token/, /\/tokens\/[^'"`]*charge/];
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' || name === 'dist' ? [] : files(path);
    return /\.ts$/.test(name) && !/spec\.ts$/.test(name) ? [path] : [];
  });

it('no code path charges a saved card', () => {
  const all = [join(__dirname, '..'), join(__dirname, '../../../worker/src')].flatMap(files);
  expect(all.length).toBeGreaterThan(200);
  const found = all.filter((f) => CHARGES.some((c) => c.test(readFileSync(f, 'utf8'))));
  expect(found).toEqual([]);
});

it('only RazorpayService talks to Razorpay', () => {
  expect(files(join(__dirname, '..')).filter((f) => readFileSync(f, 'utf8').includes('api.razorpay.com')).map((f) => f.split(/[\\/]/).pop())).toEqual(['razorpay.service.ts']);
});
