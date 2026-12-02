import { readFile } from 'node:fs/promises';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import vm from 'node:vm';
import { timingSafeEqual } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';

test('operator registration, verification, and settlement preserve payment and router ownership', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE SCHEMA auth;
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE ROLE service_role BYPASSRLS;
      CREATE TABLE auth.users(id uuid PRIMARY KEY);
      CREATE TABLE public.routers(
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), onboarding_status text DEFAULT 'pending',
        wg_public_key text, is_active boolean DEFAULT true, status text DEFAULT 'offline',
        last_seen_at timestamptz, subscription_status text, subscription_expires_at timestamptz,
        subscription_fee numeric, updated_at timestamptz
      );
    `);
    await db.exec(await readFile(new URL('../supabase/migrations/20261130000001_operator_enrollment.sql', import.meta.url), 'utf8'));
    for (const file of ['20261130000002_market_checkout.sql', '20261130000003_market_guest_settlement.sql', '20261130000004_market_billstack.sql', '20261130000006_operator_billstack.sql']) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8'));
    }
    const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
    const user = await one('INSERT INTO auth.users VALUES (gen_random_uuid()) RETURNING id');
    const router = await one('INSERT INTO routers DEFAULT VALUES RETURNING id');
    const register = country => one(`INSERT INTO operator_registrations(user_id,country,details)
      VALUES ($1,$2,jsonb_build_object('routerName',$2::text,'deviceAddress','192.168.88.1')) RETURNING id`, [user.id,country]);
    const ne = await register('NE');
    const ng = await register('NG');
    const link = (registration, device) => one('SELECT link_verified_operator_router($1,$2) AS linked', [registration.id, device.id]);
    assert.equal((await link(ne, router)).linked, false);
    const manual = () => one(`INSERT INTO operator_payments(registration_id,reference,transfer_reference,method,currency,amount)
      VALUES ($1,'NE-TEST','NE-TRANSFER','mynita','XOF',9900) RETURNING id`, [ne.id]);
    await assert.rejects(manual, /Payment is unavailable/);
    await db.query(`UPDATE routers SET status='online', onboarding_status='active', wg_public_key='key', last_seen_at=now() WHERE id=$1`, [router.id]);
    assert.equal((await link(ne, router)).linked, true);
    await assert.rejects(() => link(ng, router), /duplicate key/);
    const transfer = await manual();
    const settle = (id, method, txid = null) => one('SELECT settle_operator_payment($1,$2,$3) AS expiry', [id, method, txid]);
    assert.equal((await settle(transfer.id, 'flutterwave', '123')).expiry, null);
    const first = await settle(transfer.id, 'mynita');
    assert.ok(first.expiry > new Date());
    assert.deepEqual(await settle(transfer.id, 'mynita'), first);
    assert.deepEqual((await one('SELECT subscription_expires_at AS expiry FROM routers WHERE id=$1', [router.id])).expiry, first.expiry);
    await assert.rejects(manual, /Payment is unavailable/);
    const onlineRouter = await one(`INSERT INTO routers(onboarding_status,wg_public_key,status,last_seen_at)
      VALUES ('active','key-two','online',now()) RETURNING id`);
    const online = id => one(`INSERT INTO operator_payments(registration_id,reference,method,currency,amount)
      VALUES ($1,'AN-OP-BILLSTACK','billstack','NGN',9900) RETURNING id`, [id]);
    await assert.rejects(() => online(ng.id), /Payment is unavailable/);
    assert.equal((await link(ng, onlineRouter)).linked, true);
    await assert.rejects(() => online(ne.id), /Payment is unavailable/);
    const order = await online(ng.id);
    await db.query(`INSERT INTO market_billstack_accounts(operator_payment_id,account_reference,account_number,account_name,bank_name)
      VALUES ($1,'R-OPERATOR','0123456789','Operator test','9PSB')`, [order.id]);
    const apply = (number, session, amount) => one(`SELECT apply_billstack_operator_transfer('R-OPERATOR',$1,$2,$3) AS result`, [number, session, amount]);
    assert.equal((await apply('0123456788', 'wrong-account', 990000)).result, 'unknown');
    assert.equal((await apply('0123456789', 'underpaid', 989999)).result, 'amount_mismatch');
    assert.equal((await one('SELECT paid_until FROM operator_registrations WHERE id=$1', [ng.id])).paid_until, null);
    assert.equal((await apply('0123456789', 'correct-payment', 990000)).result, 'applied');
    const subscribedUntil = (await one('SELECT subscription_expires_at FROM routers WHERE id=$1', [onlineRouter.id])).subscription_expires_at;
    assert.ok(subscribedUntil > new Date());
    assert.equal((await apply('0123456789', 'correct-payment', 990000)).result, 'duplicate');
    assert.equal((await apply('0123456789', 'extra-payment', 990000)).result, 'extra_payment');
    assert.deepEqual((await one('SELECT paid_until FROM operator_registrations WHERE id=$1', [ng.id])).paid_until, subscribedUntil);
    await db.exec('SET ROLE authenticated');
    await assert.rejects(() => db.query('SELECT * FROM operator_registrations'), /permission denied/);
    await assert.rejects(() => settle(transfer.id, 'mynita'), /permission denied/);
    await assert.rejects(() => apply('0123456789', 'unauthorized', 990000), /permission denied/);
  } finally {
    await db.close();
  }
});

test('operator webhook trusts authenticated events and independently verified transaction data', async () => {
  const source = await readFile(new URL('../app/api/webhook/operator-flutterwave/route.js', import.meta.url), 'utf8');
  const reference = 'AN-OP-test';
  let verificationCalls = 0;
  let settlementCalls = 0;
  const authoritative = { tx_ref: reference, status: 'successful', amount: 9900, currency: 'NGN', id: 123 };
  const context = {
    timingSafeEqual, Buffer, Response, process: { env: { OPERATOR_FLUTTERWAVE_WEBHOOK_SECRET: 'operator-test-secret' } },
    operatorReferencePrefix: 'AN-OP-', operatorFlutterwaveKey: async () => 'test-key',
    verifyOperatorFlutterwave: async supplied => {
      verificationCalls++;
      assert.equal(supplied, reference);
      return authoritative;
    },
    settleFlutterwaveOperatorPayment: async (supplied, transaction) => {
      settlementCalls++;
      assert.equal(supplied, reference);
      assert.equal(transaction, authoritative);
      return 'settled';
    },
  };
  const run = vm.runInNewContext(source.replace(/^import .*;\r?\n/gm, '').replace('export async function POST', 'async function POST') + '\nPOST;', context);
  const event = { event: 'charge.completed', data: { tx_ref: reference, status: 'successful', amount: 1 } };
  const request = (payload, hash) => new Request('https://example.test/operator-webhook', {
    method: 'POST', body: JSON.stringify(payload), headers: { 'verif-hash': hash },
  });
  assert.equal((await run(request(event, 'incorrect'))).status, 401);
  assert.equal(verificationCalls, 0);
  assert.deepEqual(await (await run(request({ event: 'charge.completed' }, 'operator-test-secret'))).json(), { ignored: true });
  assert.deepEqual(await (await run(request(event, 'operator-test-secret'))).json(), { settled: true });
  assert.equal(verificationCalls, 1);
  assert.equal(settlementCalls, 1);
});
