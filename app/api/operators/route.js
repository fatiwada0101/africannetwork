import { randomUUID } from 'node:crypto';
import { supabaseAdmin } from '@/lib/supabase-server.js';
import { validateUserAuth, userUnauthorizedResponse } from '@/lib/user-auth.js';
import { operatorBilling, operatorRegistration } from '@/app/components/operatorRegistration.js';
import { operatorFlutterwaveKey, operatorPaymentCallback, operatorPaymentFields, operatorReferencePrefix, settleFlutterwaveOperatorPayment, verifyOperatorFlutterwave } from '@/lib/operator-billing.js';

const registrationFields = 'id,country,details,opted_in,verified_at,paid_until,created_at';
const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function GET(request) {
  const user = await validateUserAuth(request);
  if (!user) return userUnauthorizedResponse();
  const { data, error } = await supabaseAdmin.from('operator_registrations')
    .select(`${registrationFields},operator_payments(${operatorPaymentFields}),market_offers(title,price,enabled)`)
    .eq('user_id', user.id).order('created_at', { ascending: false });
  return error ? reply({ error: 'Could not load registrations.' }, 503) : reply({ registrations: data });
}

export async function POST(request) {
  const user = await validateUserAuth(request);
  if (!user || !user.email || !user.email_confirmed_at) return userUnauthorizedResponse('Sign in with a verified email to continue.');
  const body = await request.json().catch(() => null);
  if (!body) return reply({ error: 'Invalid request.' }, 400);
  try {
    if (body.action === 'register') {
      let input;
      try { input = operatorRegistration({ ...body.registration, email: user.email }); }
      catch (error) { return reply({ error: error.message }, 400); }
      const { country, optedIn, ...details } = input;
      const { data, error } = await supabaseAdmin.from('operator_registrations')
        .insert({ user_id: user.id, country, opted_in: optedIn, details }).select(registrationFields).single();
      if (error?.code === '23505') return reply({ error: 'This device is already registered on your account.' }, 409);
      if (error) throw error;
      return reply({ registration: data }, 201);
    }

    if (!['start-payment', 'verify-payment', 'record-transfer'].includes(body.action) || !uuid.test(body.id || '')) {
      return reply({ error: 'Invalid registration or action.' }, 400);
    }
    const { data: registration, error } = await supabaseAdmin.from('operator_registrations')
      .select(registrationFields).eq('id', body.id).eq('user_id', user.id).maybeSingle();
    if (error) throw error;
    if (!registration) return reply({ error: 'Registration not found.' }, 404);
    if (!registration.verified_at) return reply({ error: 'The router must be verified before payment.' }, 409);

    if (body.action === 'verify-payment') {
      const reference = String(body.reference || '');
      const { data: payment, error: lookupError } = await supabaseAdmin.from('operator_payments')
        .select(operatorPaymentFields).eq('registration_id', registration.id).eq('reference', reference)
        .eq('method', 'flutterwave').maybeSingle();
      if (lookupError) throw lookupError;
      if (!payment) return reply({ error: 'Payment not found.' }, 404);
      if (payment.status === 'paid') return reply({ paidUntil: registration.paid_until });
      const key = await operatorFlutterwaveKey();
      if (!key) return reply({ error: 'Flutterwave is not configured.' }, 503);
      const verified = await verifyOperatorFlutterwave(reference, key);
      const paidUntil = await settleFlutterwaveOperatorPayment(reference, verified);
      return paidUntil ? reply({ paidUntil }) : reply({ error: 'Flutterwave has not confirmed this payment yet.' }, 409);
    }

    const existing = await supabaseAdmin.from('operator_payments').select(operatorPaymentFields)
      .eq('registration_id', registration.id).eq('status', 'pending').maybeSingle();
    if (existing.error) throw existing.error;
    if (existing.data) return reply({ payment: existing.data });
    if (registration.paid_until && Date.parse(registration.paid_until) > Date.now() + 7 * 86400000) {
      return reply({ error: 'Renewal opens seven days before your current plan expires.' }, 409);
    }

    const manual = body.action === 'record-transfer';
    if (manual !== (registration.country === 'NE')) return reply({ error: 'Payment method is unavailable for this country.' }, 400);
    const method = manual ? body.method : 'flutterwave';
    const transfer = manual ? String(body.transferReference || '').trim().toUpperCase() : null;
    if (manual && (!['mynita', 'amanata'].includes(method) || !/^[A-Z0-9][A-Z0-9._/-]{2,99}$/.test(transfer))) {
      return reply({ error: 'Choose the transfer provider and enter its transaction reference.' }, 400);
    }
    const key = manual ? null : await operatorFlutterwaveKey();
    const callback = manual ? null : operatorPaymentCallback();
    if (!manual && (!key || !callback)) return reply({ error: 'Operator Flutterwave checkout is not configured.' }, 503);
    const region = operatorBilling[registration.country];
    const reference = `${operatorReferencePrefix}${randomUUID()}`;
    const inserted = await supabaseAdmin.from('operator_payments').insert({
      registration_id: registration.id, reference, transfer_reference: transfer, method, currency: region.currency, amount: region.amount,
    }).select(operatorPaymentFields).single();
    if (inserted.error?.code === '23505') return reply({ error: 'A payment is already being prepared. Refresh to see its status.' }, 409);
    if (inserted.error?.code === '23514') return reply({ error: 'Payment is unavailable for this registration. Refresh to see its status.' }, 409);
    if (inserted.error) throw inserted.error;
    if (manual) return reply({ payment: inserted.data }, 201);

    const gateway = await fetch('https://api.flutterwave.com/v3/payments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(12000),
      body: JSON.stringify({ tx_ref: reference, amount: region.amount, currency: region.currency, redirect_url: callback,
        customer: { email: user.email, name: registration.details.businessName }, meta: { type: 'operator_subscription' },
        customizations: { title: 'African Network router subscription' } }),
    });
    const checkout = await gateway.json().catch(() => null);
    const link = checkout?.data?.link;
    if (!gateway.ok || checkout?.status !== 'success' || typeof link !== 'string' || !link.startsWith('https://checkout.flutterwave.com/')) {
      if ([400, 401, 403, 422].includes(gateway.status) && checkout?.status === 'error') {
        await supabaseAdmin.from('operator_payments').update({ status: 'rejected' }).eq('id', inserted.data.id).eq('status', 'pending');
      }
      return reply({ error: 'Checkout could not be opened. Refresh before trying again.' }, 502);
    }
    const saved = await supabaseAdmin.from('operator_payments').update({ checkout_url: link })
      .eq('id', inserted.data.id).select(operatorPaymentFields).single();
    if (saved.error) throw saved.error;
    return reply({ payment: saved.data }, 201);
  } catch {
    return reply({ error: 'The operator service could not complete the request. Refresh to check its status.' }, 503);
  }
}
