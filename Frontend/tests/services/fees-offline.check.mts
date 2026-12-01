// Parents never pay in the app: no payment-order, checkout or mock-payment code path is left in the
// frontend, and the parent fee page only reads dues and recorded receipts. Run with: npm run test:services
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('../../src/', import.meta.url));
let fails = 0;
const check = (n: string, c: boolean, x?: unknown) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + JSON.stringify(x))); };

const files: string[] = [];
const walk = (d: string) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(ts|tsx)$/.test(f)) files.push(p);
  }
};
walk(SRC);

// Anything that would start an online payment from the browser.
const forbidden = [/createOrder\s*\(/, /confirmMockPayment/, /verifyPayment/, /checkout\.razorpay\.com/, /\/fees\/orders/, /new\s+Razorpay\s*\(/];
for (const re of forbidden) {
  const hits = files.filter(f => re.test(readFileSync(f, 'utf8'))).map(f => f.slice(SRC.length));
  check(`no frontend code matches ${re}`, hits.length === 0, hits);
}

// The parent fee page: dues + receipts + print, no pay button or checkout.
const page = readFileSync(join(SRC, 'modules/parent/app/ParentFeesPage.tsx'), 'utf8');
check('fee page prints recorded receipts', page.includes('PdfService.printFeeReceipt'));
check('fee page lists recorded payments', page.includes('feeService.listPayments'));
check('fee page has no pay / checkout action', !/payAmount|parent\.fees\.pay'|parent\.fees\.checkout|mockCheckout|promptSensitiveActionAuth/.test(page));
check('fee page does not claim a payment releases the hall ticket', !/automatically unlock/i.test(page));
check('on-screen receipt names the student and class', /parent\.fees\.student'/.test(page) && /parent\.fees\.class'/.test(page));
check('default charge names and refund statuses are translated', /parent\.fees\.category_\$\{/.test(page) && /parent\.fees\.refundStatus_\$\{/.test(page));
const { ageText } = await import(new URL('../../src/services/busService.ts', import.meta.url).href);
check('bus age text stays English for English', ageText(Date.now() - 5000) === '5 s ago', ageText(Date.now() - 5000));
check('bus age text is localised for Telugu', !/ago/.test(ageText(Date.now() - 120_000, 'te')) && ageText(Date.now() - 120_000, 'te').length > 0, ageText(Date.now() - 120_000, 'te'));

// The student fee screen: balances and recorded receipts only; no checkout, no local "paid", no old payment API.
const studentPage = readFileSync(join(SRC, 'modules/student/StudentFees.tsx'), 'utf8');
check('student fee page has no checkout / payment modal', !/showPaymentModal|handlePayNowSubmit|Authorize Payment|Payment Gateway/i.test(studentPage));
check('student fee page never marks dues paid locally', !/processFeePayment/.test(studentPage));
check('student fee page does not call the old payment API', !/collectPayment|FeeApiService/.test(studentPage));
check('student fee page shows receipts and how to pay at the counter', /Receipts issued by the school fee office/.test(studentPage) && /school fee counter/.test(studentPage));
const callsCollect = files.filter(f => /\.collectPayment\s*\(/.test(readFileSync(f, 'utf8'))).map(f => f.slice(SRC.length));
check('no screen calls the old collectPayment endpoint', callsCollect.length === 0, callsCollect);

// The fee service a parent uses has no write method at all.
const mem: Record<string, string> = {};
(globalThis as any).window = { localStorage: { getItem: (k: string) => (k in mem ? mem[k] : null), setItem: (k: string, v: string) => { mem[k] = v; }, removeItem: (k: string) => { delete mem[k]; }, key: (i: number) => Object.keys(mem)[i] ?? null, get length() { return Object.keys(mem).length; } } };
const { feeService } = await import(new URL('../../src/services/feeService.ts', import.meta.url).href);
const methods = Object.getOwnPropertyNames(Object.getPrototypeOf(feeService)).filter(m => m !== 'constructor').sort();
check('parent fee service only reads (getSummary, listPayments)', JSON.stringify(methods) === JSON.stringify(['getSummary', 'listPayments']), methods);

console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
if (fails) process.exit(1);
