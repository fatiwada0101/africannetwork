import { createHmac, timingSafeEqual } from 'node:crypto';

const api = 'https://api.billstack.co/v2/thirdparty';
const banks = new Set(['9PSB', 'SAFEHAVEN', 'PROVIDUS']);
export const billstackSecret = () => process.env.BILLSTACK_SECRET_KEY?.trim();

export function billstackBank() {
  const bank = process.env.BILLSTACK_MARKET_BANK?.trim() || '9PSB';
  return banks.has(bank) ? bank : null;
}

export function billstackAvailable() {
  return process.env.BILLSTACK_MARKET_ENABLED === 'true' && Boolean(billstackSecret() && billstackBank());
}

export async function billstackRequest(endpoint, body) {
  const key = billstackSecret();
  if (!key) throw new Error('BillStack is unavailable.');
  const result = await fetch(`${api}/${endpoint}/`, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const envelope = await result.json().catch(() => null);
  if (!result.ok || envelope?.status !== true || !envelope.data) {
    throw Object.assign(new Error('BillStack request failed.'), { status: result.status });
  }
  return envelope.data;
}

export function verifyBillstackWebhook(raw, headers, secret, now = Date.now()) {
  const timestamp = headers.get('x-wiaxy-timestamp') || '';
  const signature = headers.get('x-wiaxy-signature-256') || '';
  if (!secret || !/^\d{10}$/.test(timestamp) || !/^[a-f\d]{64}$/i.test(signature)
    || Math.abs(now / 1000 - Number(timestamp)) > 300) return false;
  const expected = createHmac('sha256', secret).update(`${timestamp}.`).update(raw).digest();
  return timingSafeEqual(Buffer.from(signature, 'hex'), expected);
}

export function billstackKobo(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const match = /^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(String(value));
  if (!match) return null;
  const kobo = Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'));
  return kobo > 0 ? kobo : null;
}

export function parseBillstackPayment(data, account, session) {
  const amount = billstackKobo(data?.amount);
  if (data?.status !== 'SUCCESS' || data.method !== 'TRANSFER' || data.reference !== account.account_reference
    || data.nuban !== account.account_number || data.session_id !== session || data.transaction_ref !== session
    || (data.currency != null && data.currency !== 'NGN') || !amount) return null;
  return { p_account: data.reference, p_number: data.nuban, p_session: session, p_amount_kobo: amount };
}
