import { supabaseAdmin } from '@/lib/supabase-server.js';
import { hashBootstrapToken } from '@/lib/zero-touch-onboarding.js';

const headers = { 'Cache-Control': 'no-store' };
const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

export async function POST(request) {
  const key = request.headers.get('X-Operator-Router-Key') || '';
  if (!/^[a-f0-9]{64}$/.test(key)) return new Response(null, { status: 401, headers });
  const input = await request.json().catch(() => null);
  if (!input || Array.isArray(input) || typeof input !== 'object' || (input.batch !== undefined
    && (!uuid.test(input.batch || '') || !['ready', 'hotspot_required', 'voucher_failed'].includes(input.result)))) {
    return new Response(null, { status: 400, headers });
  }
  try {
    const { data, error } = await supabaseAdmin.rpc('sync_operator_vouchers', {
      p_hash: hashBootstrapToken(key), p_batch: input.batch ?? null, p_result: input.result ?? null,
    });
    if (error) return new Response(null, { status: 503, headers });
    if (data === null) return new Response(null, { status: 401, headers });
    return Response.json(data, { headers });
  } catch { return new Response(null, { status: 503, headers }); }
}
