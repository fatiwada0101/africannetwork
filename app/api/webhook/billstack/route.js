import { billstackRequest, billstackSecret, parseBillstackPayment, verifyBillstackWebhook } from '@/lib/billstack.js';
import { supabaseAdmin } from '@/lib/supabase-server.js';

const accepted = () => Response.json({ status: true, message: 'successful' });
const unavailable = () => Response.json({ status: false, message: 'Payment verification unavailable' }, { status: 503 });

// BillStack's dashboard uses a GET request to check the registered URL.
export function GET() {
  return new Response(null, { status: billstackSecret() ? 200 : 503, headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request) {
  const secret = billstackSecret();
  if (!secret) return unavailable();
  if (Number(request.headers.get('content-length')) > 32768) return new Response(null, { status: 413 });
  const raw = Buffer.from(await request.arrayBuffer());
  if (raw.length > 32768) return new Response(null, { status: 413 });
  if (!verifyBillstackWebhook(raw, request.headers, secret)) return new Response(null, { status: 401 });
  let event;
  try { event = JSON.parse(raw.toString('utf8')); } catch { return new Response(null, { status: 400 }); }
  if (event?.event !== 'PAYMENT_NOTIFICATION' || event.data?.type !== 'RESERVED_ACCOUNT_TRANSACTION') return accepted();
  const { reference, transaction_ref, wiaxy_ref } = event.data;
  const session = transaction_ref || wiaxy_ref;
  if (typeof session !== 'string' || !/^[A-Za-z0-9_.:/-]{3,128}$/.test(session)
    || (transaction_ref && wiaxy_ref && transaction_ref !== wiaxy_ref)
    || typeof reference !== 'string' || !/^[A-Za-z0-9_-]{3,150}$/.test(reference)) return new Response(null, { status: 400 });

  try {
    const account = await supabaseAdmin.from('market_billstack_accounts').select('account_reference,account_number,operator_payment_id')
      .eq('account_reference', reference).maybeSingle();
    if (account.error) return unavailable();
    if (!account.data) return accepted();
    const payment = await billstackRequest('getTransaction', { session_id: session });
    const match = parseBillstackPayment(payment, account.data, session);
    if (!match) return unavailable();
    const settlement = account.data.operator_payment_id ? 'apply_billstack_operator_transfer' : 'apply_billstack_market_transfer';
    const result = await supabaseAdmin.rpc(settlement, match);
    return result.error || result.data === 'unknown' ? unavailable() : accepted();
  } catch {
    return unavailable();
  }
}
