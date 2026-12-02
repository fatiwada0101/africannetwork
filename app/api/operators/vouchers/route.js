import { randomBytes } from 'node:crypto';
import { supabaseAdmin } from '@/lib/supabase-server.js';
import { validateUserAuth, userUnauthorizedResponse } from '@/lib/user-auth.js';

const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const fields = 'id,title,duration_seconds,data_bytes,codes,status,failure,created_at';
const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function GET(request) {
  const user = await validateUserAuth(request);
  if (!user?.email_confirmed_at) return userUnauthorizedResponse();
  const id = new URL(request.url).searchParams.get('router') || '';
  if (!uuid.test(id)) return reply({ error: 'Choose a router.' }, 400);
  const { data, error } = await supabaseAdmin.from('operator_registrations').select('id,user_id,voucher_sync_at').eq('id', id).eq('user_id', user.id).maybeSingle();
  if (error) return reply({ error: 'Voucher history is temporarily unavailable.' }, 503);
  if (!data) return reply({ error: 'Router registration was not found.' }, 404);
  const batches = await supabaseAdmin.from('operator_voucher_batches').select(fields).eq('registration_id', id)
    .order('created_at', { ascending: false }).limit(30);
  if (batches.error) return reply({ error: 'Voucher history is temporarily unavailable.' }, 503);
  return reply({ syncAt: data.voucher_sync_at, batches: batches.data.map(({ codes, ...batch }) => ({
    ...batch, count: codes.length, ...(batch.status === 'ready' ? { codes } : {}),
  })) });
}

export async function POST(request) {
  const user = await validateUserAuth(request);
  if (!user?.email_confirmed_at) return userUnauthorizedResponse();
  const input = await request.json().catch(() => null);
  const title = typeof input?.title === 'string' ? input.title.trim() : '';
  const retry = input?.action === 'retry';
  if (!input || !uuid.test(input.router || '') || !uuid.test(input.batch || '') || (!retry && (!title || title.length > 60
    || !Number.isInteger(input.seconds) || input.seconds < 300 || input.seconds > 2592000
    || !Number.isInteger(input.megabytes) || input.megabytes < 0 || input.megabytes > 1000000
    || !Number.isInteger(input.count) || input.count < 1 || input.count > 25))) {
    return reply({ error: 'Enter a name, 5 minutes to 30 days of connected time, and 1–25 vouchers.' }, 400);
  }
  const codes = retry ? null : Array.from({ length: input.count }, () => `AN${randomBytes(6).toString('hex').toUpperCase()}`);
  const { data, error } = await supabaseAdmin.rpc('queue_operator_vouchers', {
    p_owner: user.id, p_registration: input.router, p_id: input.batch, p_title: title,
    p_duration: retry ? null : input.seconds, p_bytes: retry ? null : input.megabytes * 1000000, p_codes: codes,
  });
  if (error?.code === '23505') return reply({ error: 'This batch reference is already in use.' }, 409);
  if (error) return reply({ error: 'Could not queue the vouchers. Try again.' }, 503);
  if (data) return reply({ queued: true }, 202);
  return reply({ error: retry ? 'This batch can’t be retried. Check its status and your subscription.'
    : 'Use your connected router with an active subscription. A router can hold up to ten queued batches.' }, 409);
}
