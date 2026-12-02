import { supabaseAdmin } from './supabase-server.js';
import { billstackBank, billstackRequest, billstackSecret } from './billstack.js';

export const marketBillstackBankFields = 'account_number,account_name,bank_name';
export const billstackMarketSetting = 'billstack_market';

export async function readBillstackMarketSettings() {
  const { data, error } = await supabaseAdmin.from('app_settings').select('value')
    .eq('key', billstackMarketSetting).maybeSingle();
  if (error) throw error;
  const bank = billstackBank();
  const configured = Boolean(billstackSecret() && bank);
  const enabled = typeof data?.value?.enabled === 'boolean' ? data.value.enabled : process.env.BILLSTACK_MARKET_ENABLED === 'true';
  return { enabled: configured && enabled, configured, bank };
}

export async function billstackAvailable() {
  if (!billstackSecret() || !billstackBank()) return false;
  try { return (await readBillstackMarketSettings()).enabled; }
  catch { return false; }
}

export function billstackCustomer(input, email) {
  const firstName = typeof input.firstName === 'string' ? input.firstName.trim() : '';
  const lastName = typeof input.lastName === 'string' ? input.lastName.trim() : '';
  const phone = typeof input.phone === 'string' ? input.phone.trim().replace(/[\s()-]/g, '').replace(/^\+234/, '0') : '';
  const namePattern = /^[\p{L}\p{M}][\p{L}\p{M} .’'-]{0,59}$/u;
  return namePattern.test(firstName) && namePattern.test(lastName) && /^0[789]\d{9}$/.test(phone)
    ? { email, firstName, lastName, phone } : null;
}

export async function saveBillstackAccount(reference, customer, owner = { order_reference: reference }) {
  const bank = billstackBank();
  const data = await billstackRequest(customer ? 'generateVirtualAccount' : 'getVirtualAccount', customer
    ? { ...customer, reference, bank } : { reference });
  if ((!customer || data.merchant_reference != null) && data.merchant_reference !== reference) throw new Error('BillStack order reference mismatch.');
  const account = Array.isArray(data.account) && data.account.find(item => item.bank_id === bank);
  if (typeof data.reference !== 'string' || !/^[A-Za-z0-9_-]{3,150}$/.test(data.reference)
    || !account || typeof account.account_number !== 'string' || !/^\d{10}$/.test(account.account_number)
    || typeof account.account_name !== 'string' || !account.account_name || account.account_name.length > 160
    || typeof account.bank_name !== 'string' || !account.bank_name || account.bank_name.length > 120) {
    throw new Error('BillStack did not return a valid account.');
  }
  const { error } = await supabaseAdmin.from('market_billstack_accounts').upsert({
    ...owner, account_reference: data.reference, account_number: account.account_number,
    account_name: account.account_name, bank_name: account.bank_name,
  }, { onConflict: Object.keys(owner)[0], ignoreDuplicates: true });
  if (error) throw error;
}
