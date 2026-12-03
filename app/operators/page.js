'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ArrowUpRightIcon, GlobeIcon, NetworkIcon, ShieldIcon, WalletIcon, WifiIcon } from '../components/Icons';
import { PlatformFooter, PlatformHeader } from '../components/PlatformShell';
import RouterModelPicker from '../components/RouterModelPicker';
import MarketCheckoutSettings from '../components/MarketCheckoutSettings';
import MarketSettlement from '../components/MarketSettlement';
import OperatorAccountForm from './OperatorAccountForm';
import OperatorConnectionCard from './OperatorConnectionCard';
import OperatorPaymentHistory from './OperatorPaymentHistory';
import OperatorVouchers from './OperatorVouchers';
import { OperatorOverview, OperatorWorkspaceNav, workspaceSection } from './OperatorWorkspaceNav';
import { OperatorSalesReport, OperatorStaff } from './OperatorManagement';
import OperatorRouterTools from './OperatorRouterTools';
import { marketCities, monthlyFee, operatorBilling, operatorRegistration } from '../components/operatorRegistration';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { createPaymentHeaders } from '../../lib/payment-client';
import { haptic } from '../../lib/haptics';

const sections = [
  { href: '#registration', name: 'Registration', icon: NetworkIcon },
  { href: '#marketplace', name: 'Public profile', icon: GlobeIcon },
  { href: '#subscription', name: 'Subscription', icon: WalletIcon },
];

export default function OperatorPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const dashboard = usePathname() === '/operators/dashboard';
  const [fields, setFields] = useState({ country: 'NG' });
  const [registrations, setRegistrations] = useState([]);
  const [selected, setSelected] = useState('');
  const [workspace, setWorkspace] = useState('overview');
  const [marketBatch, setMarketBatch] = useState(null);
  const [method, setMethod] = useState('mynita');
  const [onlineMethod, setOnlineMethod] = useState('');
  const [onlineMethods, setOnlineMethods] = useState([]);
  const [billingContact, setBillingContact] = useState(null);
  const [editBillingContact, setEditBillingContact] = useState(false);
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const announcedPayment = useRef(null);

  async function api(body, signal) {
    const { data } = await supabase.auth.getSession();
    if (!data.session?.access_token) throw new Error('Sign in to manage your registrations.');
    const response = await fetch('/api/operators', {
      headers: createPaymentHeaders(data.session.access_token), signal,
      ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'Please try again.');
    return payload;
  }

  function showRegistrations(list) {
    setRegistrations(list);
    const params = new URLSearchParams(window.location.search);
    const returnedReference = params.get('tx_ref');
    const requestedRouter = list.find(item => item.id === params.get('router'));
    const returnedRegistration = list.find(item => item.operator_payments?.some(payment => payment.reference === returnedReference));
    setSelected(current => list.some(item => item.id === current) ? current : requestedRouter?.id || returnedRegistration?.id || list[0]?.id || '');
  }

  function showDashboard(result) {
    showRegistrations(result.registrations);
    setBillingContact(result.billingContact || null);
    const methods = result.methods || [];
    setOnlineMethods(methods);
    setOnlineMethod(current => methods.includes(current) ? current : methods[0] || '');
  }

  useEffect(() => {
    if (!dashboard) return;
    function readSection() {
      const url = new URL(window.location.href);
      setWorkspace(workspaceSection(url.hash || (url.searchParams.has('tx_ref') ? '#subscription' : '')));
    }
    readSection();
    window.addEventListener('hashchange', readSection);
    return () => window.removeEventListener('hashchange', readSection);
  }, [dashboard]);

  useEffect(() => {
    if (!dashboard || !selected) return;
    const target = window.location.hash;
    if (['#payments', '#checkout-settings', '#owner-contact'].includes(target)) {
      document.getElementById(target.slice(1))?.scrollIntoView({ block: 'start' });
    }
  }, [dashboard, selected, workspace]);

  useEffect(() => {
    if (!user?.id) {
      setRegistrations([]);
      setSelected('');
      setBillingContact(null);
      setEditBillingContact(false);
      return;
    }
    const controller = new AbortController();
    api(null, controller.signal).then(result => showDashboard(result)).catch(error => {
      if (!controller.signal.aborted) setError(error.message);
    });
    return () => controller.abort();
  }, [user?.id]);

  function change(event) {
    const { name, value, checked, type } = event.target;
    setFields(previous => ({
      ...previous,
      [name]: type === 'checkbox' ? checked : value,
      ...(name === 'country' ? { city: '' } : {}),
    }));
    setNotice('');
    setError('');
  }

  async function submitRegistration(event) {
    event.preventDefault();
    if (!user || busy) return;
    setBusy(true);
    setError('');
    try {
      const registration = operatorRegistration({ ...fields, email: user.email });
      const result = await api({ action: 'register', registration });
      setRegistrations(current => [result.registration, ...current]);
      setSelected(result.registration.id);
      router.push(`/operators/dashboard?router=${encodeURIComponent(result.registration.id)}#subscription`);
    } catch (validationError) {
      setError(validationError.message);
    } finally {
      setBusy(false);
    }
  }

  async function runPayment(action, extra = {}) {
    if (busy) return;
    haptic();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (action) {
        const result = await api({ action, id: selected, ...extra });
        if (action === 'start-payment' && result.payment.checkout_url) {
          window.location.assign(result.payment.checkout_url);
          return;
        }
        setNotice(action === 'verify-payment' ? 'Payment confirmed.' : action === 'record-transfer' ? 'Transfer submitted for admin review.' : 'See your transfer details below.');
      }
      showDashboard(await api());
    } catch (problem) {
      setError(problem.message);
      haptic('error');
      if (['start-payment', 'verify-payment'].includes(action)) {
        try { showDashboard(await api()); } catch {}
      }
    } finally {
      setBusy(false);
    }
  }

  async function saveBillingContact(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await api({ action: 'save-billing-contact', fullName: form.get('fullName'), phone: form.get('phone') });
      setBillingContact(result.billingContact);
      setEditBillingContact(false);
      setNotice('Owner contact saved. You can pay with BillStack.');
    } catch (problem) { setError(problem.message); }
    finally { setBusy(false); }
  }

  const current = registrations.find(item => item.id === selected);
  const isOwner = !current?.role || current.role === 'owner';
  const visibleWorkspace = !isOwner && ['connection','subscription'].includes(workspace) ? 'overview' : workspace;
  const registrationRegion = operatorBilling[fields.country];
  const country = current?.country || fields.country;
  const payment = operatorBilling[country];
  const pending = current?.operator_payments?.find(item => item.status === 'pending');
  const prepaid = current && !current.verified_at && current.operator_payments?.some(item => item.status === 'paid');
  const latestPayment = [...(current?.operator_payments || [])].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
  const mismatch = pending?.operator_billstack_transfers?.some(item => item.disposition === 'amount_mismatch');
  const paymentState = prepaid ? 'confirmed' : mismatch ? 'amount mismatch' : pending?.provider_failed_at ? 'attempt failed'
    : pending ? 'awaiting confirmation' : latestPayment?.status === 'rejected' ? 'declined' : latestPayment?.status === 'paid' ? 'confirmed' : 'payment required';
  const offeredMethods = onlineMethods;
  const selectedMethod = offeredMethods.includes(onlineMethod) ? onlineMethod : offeredMethods[0];
  const billstackAccount = pending?.method === 'billstack' ? pending.bank_account : null;
  const renewalOpen = !current?.paid_until || Date.parse(current.paid_until) <= Date.now() + 7 * 86400000;
  const showBillingContact = current?.country === 'NG' && selectedMethod === 'billstack' && !pending && !prepaid
    && renewalOpen && billingContact && (!billingContact.ready || editBillingContact);
  const online = current?.router?.status === 'online' && Date.now() - Date.parse(current.router.last_seen_at) < 5 * 60000;
  useEffect(() => {
    const previous = announcedPayment.current;
    if (previous && previous.id === current?.id && previous.state !== paymentState) {
      if (paymentState === 'confirmed') haptic('success');
      if (['declined', 'amount mismatch', 'attempt failed'].includes(paymentState)) haptic('error');
    }
    announcedPayment.current = current ? { id: current.id, state: paymentState } : null;
  }, [current?.id, paymentState]);
  const watchStatus = Boolean(dashboard && user && current && !busy && (pending || current.connectionPrepared));
  useEffect(() => {
    if (!watchStatus) return;
    const abort = new AbortController();
    const timer = setInterval(() => api(null, abort.signal).then(result => {
      if (!abort.signal.aborted) showDashboard(result);
    }).catch(() => {}), pending ? 12000 : 25000);
    return () => { clearInterval(timer); abort.abort(); };
  }, [watchStatus, user?.id, selected, Boolean(pending)]);

  async function prepareConnection(voucherSync) {
    const result = await api({ action: 'prepare-router-connection', id: selected, voucherSync });
    setRegistrations(list => list.map(item => item.id === selected ? { ...item, connectionPrepared: true, voucher_sync_at: null, voucher_tools_at: null } : item));
    return result;
  }

  async function copyBankAccount(account) {
    try { await navigator.clipboard.writeText(account); haptic('success'); setNotice('Bank account number copied.'); }
    catch { setNotice('Select and copy the bank account number shown in Billing.'); }
  }

  function selectRouter(id) {
    setSelected(id);
    setReference('');
    setError('');
    setNotice('');
    setMarketBatch(null);
    const url = new URL(window.location.href);
    url.searchParams.set('router', id);
    window.history.replaceState(null, '', url);
  }
  const inputProps = name => ({ name, value: fields[name] || '', onChange: change });

  return (
    <div className="an-site">
      <PlatformHeader />
      <main className="an-container an-inner-page">
        <section className={dashboard ? 'an-owner-hero an-workbench-hero' : 'an-operator-hero'} aria-labelledby="operator-title">
          <div>
            <p className="an-eyebrow">Operator workspace</p>
            <h1 id="operator-title">{dashboard ? 'Router owner dashboard' : 'Register your MikroTik network'}</h1>
            <p>{dashboard ? 'Manage your routers, Wi-Fi vouchers, and sales.' : 'Create your account and register your MikroTik network.'}</p>
            {(!dashboard || !current) && <div className="an-actions">
              {user ? (!dashboard || registrations.length === 0) && <Link className="an-button an-button-primary" href={dashboard ? '/operators#registration' : '/operators/dashboard'}>{dashboard ? 'Register a router' : 'Open owner dashboard'}</Link> : !loading && <>
                <Link className="an-button an-button-primary" href={dashboard ? '/operators#registration' : '#registration'}>Create account and password</Link>
                <Link className="an-button an-button-secondary" href="/auth?return=operators">Owner sign in</Link>
              </>}
            </div>}
          </div>
          {!dashboard && <span className="an-operator-hero-icon" aria-hidden="true"><NetworkIcon size={60} /></span>}
        </section>

        <div className={dashboard ? `an-owner-content${current ? ' an-workbench' : ''}` : 'an-workspace'}>
          {dashboard && current && <OperatorWorkspaceNav section={visibleWorkspace} selected={selected} registrations={registrations} changeRouter={selectRouter} isOwner={isOwner} />}
          {!dashboard && <aside className="an-workspace-menu an-card">
            <p className="an-eyebrow">Workspace</p>
            <nav aria-label="Operator sections">
              {sections.filter(({ href }) => user || href !== '#marketplace').map(({ href, name, icon: Icon }) => <Link key={href} href={href === '#subscription' ? '/operators/dashboard#subscription' : `/operators${href}`}><Icon size={18} /> {name}</Link>)}
              <Link href="/reseller"><ArrowUpRightIcon size={18} /> Reseller portal</Link>
              <Link href="/docs"><ArrowUpRightIcon size={18} /> Developer API</Link>
            </nav>
          </aside>}

          <div className="an-workspace-form">
          {!dashboard && !user && <OperatorAccountForm loading={loading} onAccountCreated={() => setNotice('Account created. You can now submit your router registration.')} />}
          {!dashboard && user && <form className="an-workspace-form" onSubmit={submitRegistration}>
            <section className="an-card an-form-card" id="registration" aria-labelledby="register-title">
              <div className="an-card-heading">
                <span className="an-icon-tile"><NetworkIcon size={22} /></span>
                <div><h2 id="register-title">Register your network</h2><p>Add your business and MikroTik device details.</p></div>
              </div>
              <p>Signed in as <strong>{user.email}</strong>. <Link className="an-text-link" href="/auth/reset-password?return=operators">Set or change your account password</Link>.</p>
              <fieldset className="an-fields">
                <legend>Business details</legend>
                <label>Business name<input {...inputProps('businessName')} autoComplete="organization" maxLength={100} required /></label>
                <label>Contact email<input value={user?.email || ''} type="email" readOnly placeholder="Sign in to use your verified email" /></label>
                <label>Country
                  <select {...inputProps('country')} aria-label="Country" autoComplete="country">
                    {Object.entries(operatorBilling).map(([code, info]) => <option key={code} value={code}>{info.country}</option>)}
                  </select>
                </label>
                <label>City or service area<input {...inputProps('city')} autoComplete="address-level2" list="operator-cities" maxLength={90} required /></label>
                <datalist id="operator-cities">{marketCities.filter(city => city.country === fields.country).map(city => <option key={city.name} value={city.name} />)}</datalist>
              </fieldset>
              <p className="an-note">Your subscription costs {monthlyFee(fields.country)} per 30 days in {registrationRegion.country}. Save your details, confirm payment in Billing, then connect your router. The first 30 days start on connection.</p>
              <fieldset className="an-fields">
                <legend>MikroTik device</legend>
                <label>Router name<input {...inputProps('routerName')} placeholder="e.g. Ikeja Office" maxLength={100} required /></label>
                <label>Device address<input {...inputProps('deviceAddress')} placeholder="192.168.88.1 or router hostname" maxLength={253} required /></label>
                <RouterModelPicker value={fields.model || ''} onChange={model => setFields(previous => ({ ...previous, model }))} />
                <label>Serial number <span className="an-optional">optional</span><input {...inputProps('serial')} maxLength={100} /></label>
              </fieldset>
              <div className="an-note">
                <ShieldIcon size={20} />
                <p>After payment is confirmed, the owner dashboard will give you a single setup command to paste into WinBox.</p>
              </div>
            </section>

            <section className="an-card an-form-card" id="marketplace" aria-labelledby="profile-title">
              <div className="an-card-heading">
                <span className="an-icon-tile"><GlobeIcon size={22} /></span>
                <div><h2 id="profile-title">Public operator profile</h2><p>Choose how your business would appear to buyers.</p></div>
              </div>
              <label>Public description <span className="an-optional">optional</span><textarea {...inputProps('description')} rows={3} maxLength={300} placeholder="Describe your hotspot coverage and service." /></label>
              <label className="an-checkbox">
                <input type="checkbox" name="optedIn" checked={Boolean(fields.optedIn)} onChange={change} />
                <span><strong>Opt in to the public voucher market</strong><small>After verification, use Public market checkout settings to add voucher stock and enable sales. Buyers can then find your business name, service area, and available offer. Your contact email, router address, and serial number stay private.</small></span>
              </label>
              {fields.optedIn && (
                <article className="an-profile-preview">
                  <span className="an-icon-tile"><WifiIcon size={22} /></span>
                  <div><h3>{fields.businessName?.trim() || 'Your network name'}</h3><p>{[fields.city, operatorBilling[fields.country].country].filter(Boolean).join(', ')}</p>
                    {fields.description && <p className="an-profile-description">{fields.description}</p>}
                  </div>
                  <span className="an-tag">Profile preview</span>
                </article>
              )}
            </section>

            <button className="an-button an-button-primary" disabled={busy || !user.email_confirmed_at}>Save details and continue to payment</button>
            {!user.email_confirmed_at && <p className="an-note">Confirm your email before submitting the router registration.</p>}
          </form>}
            {notice && <p role="status" className="an-form-status">{notice}</p>}
            {current && !dashboard && <Link className="an-button an-button-secondary" href="/operators/dashboard">Open owner dashboard</Link>}
            {error && <p role="alert" className="an-form-error">{error}</p>}

            {dashboard && current && <>
              <div hidden={visibleWorkspace !== 'overview'}><OperatorOverview registration={current} online={online} pending={pending} prepaid={prepaid} isOwner={isOwner} /></div>
              {isOwner && <div className="an-workspace-form" key={current.id} hidden={visibleWorkspace !== 'connection'}><OperatorConnectionCard registration={current} online={online} prepaid={prepaid} prepare={prepareConnection} refresh={() => runPayment(null)} />
                <OperatorRouterTools registration={current} /><OperatorStaff registration={current} active={visibleWorkspace === 'connection'} /></div>}
              <div hidden={visibleWorkspace !== 'vouchers'}><OperatorVouchers key={current.id} registration={current} active={visibleWorkspace === 'vouchers'} onStageForMarket={batch => {
                setMarketBatch({ ...batch, registrationId: current.id });
                window.location.hash = 'voucher-tools';
              }} /></div>
            </>}

            <div className="an-workspace-form" hidden={(dashboard && current && visibleWorkspace !== 'subscription') || !isOwner}>
            {showBillingContact && <form className="an-card an-form-card" id="owner-contact" onSubmit={saveBillingContact}>
              <div><h2>Owner contact details</h2><p>Save this once so BillStack can create a transfer account when you pay.</p></div>
              <div className="an-grid an-grid-two">
                <label>Full name<input name="fullName" autoComplete="name" defaultValue={billingContact.fullName} required maxLength={121} /></label>
                <label>Mobile number<input name="phone" type="tel" autoComplete="tel" defaultValue={billingContact.phone} required maxLength={30} placeholder="08012345678 or +2348012345678" /></label>
              </div>
              <div className="an-actions">
                <button className="an-button an-button-primary" disabled={busy}>Save owner contact</button>
                {billingContact.ready && <button type="button" className="an-button an-button-secondary" onClick={() => setEditBillingContact(false)}>Cancel</button>}
              </div>
            </form>}

            <section className="an-card an-form-card" id="subscription" aria-labelledby="subscription-title">
              <div className="an-card-heading">
                <span className="an-icon-tile"><WalletIcon size={22} /></span>
                <div><h2 id="subscription-title">Operator subscription</h2><p>{payment.country} · {country === 'NG' ? 'Online payment' : payment.method}</p></div>
                <div className="an-monthly"><strong>{monthlyFee(country)}</strong><span> / 30 days</span></div>
              </div>
              {!dashboard && registrations.length > 0 && (
                <label>Registered router
                  <select value={selected} onChange={event => { setSelected(event.target.value); setReference(''); }}>
                    {registrations.map(item => <option key={item.id} value={item.id}>{item.details.routerName}</option>)}
                  </select>
                </label>
              )}
              {current ? <><div className="an-order-state" role="status" data-state={paymentState}><strong>{paymentState}</strong>{latestPayment && <span>{latestPayment.reference}</span>}</div><p className="an-note">{current.verified_at ? 'Router setup is complete.' : prepaid ? 'Payment received. Your 30 days start when this router connects.' : 'Router setup unlocks when your payment is confirmed.'}
                {current.paid_until ? ` Subscription ${Date.parse(current.paid_until) > Date.now() ? 'active until' : 'expired on'} ${new Date(current.paid_until).toLocaleDateString()}.` : ''}
                {current.verified_at && !current.paid_until && !pending ? ' Subscription unpaid.' : ''}
              </p></> : <p>{user ? <>No routers registered yet. <Link href="/operators#registration">Register your MikroTik</Link>.</> : 'Sign in with your operator email and password to see your routers and payment status.'}</p>}
              {prepaid && <a className="an-button an-button-primary" href={dashboard ? '#connection' : '/operators/dashboard#connection'}>Continue to router setup</a>}
              {current && <button type="button" className="an-button an-button-secondary" disabled={busy} onClick={() => runPayment(null)}>Refresh status</button>}
              {current && !prepaid && (pending ? (
                <div className="an-actions">
                  {pending.method === 'flutterwave' ? <>
                    {pending.provider_failed_at && <p className="an-note">Flutterwave reported a failed attempt. Resume the same checkout to try again.</p>}
                    {pending.checkout_url && <a className="an-button an-button-primary" href={pending.checkout_url}>Resume Flutterwave checkout</a>}
                    <button type="button" className="an-button an-button-secondary" disabled={busy} onClick={() => runPayment('verify-payment', { reference: pending.reference })}>Check Flutterwave payment</button>
                  </> : pending.method === 'billstack' ? (billstackAccount ? <div className="an-form-card">
                    {pending.operator_billstack_transfers?.some(transfer => transfer.disposition === 'amount_mismatch') ? <p>BillStack received a different amount. Contact support with payment reference {pending.reference}.</p> : <>
                      <p>Send exactly <strong>{monthlyFee('NG', pending.amount)}</strong> in one transfer. This page checks for confirmation automatically.</p>
                      <div className="an-recipient"><span>{billstackAccount.bank_name} · {billstackAccount.account_name}</span><strong>{billstackAccount.account_number}</strong><button type="button" className="an-button an-button-secondary" onClick={() => copyBankAccount(billstackAccount.account_number)}>Copy account number</button></div>
                    </>}
                  </div> : <button type="button" className="an-button an-button-secondary" disabled={busy} onClick={() => runPayment('recover-billstack')}>Recover BillStack transfer details</button>) : <p>Your transfer {pending.transfer_reference} is awaiting admin review.</p>}
                </div>
              ) : !renewalOpen ? <p>Renewal opens seven days before your plan expires.</p> : country === 'NG' ? (
                selectedMethod ? <form className="an-form-card" onSubmit={event => { event.preventDefault(); runPayment('start-payment', { method: selectedMethod }); }}>
                  {offeredMethods.length > 1 && <label>Payment method<select value={selectedMethod} onChange={event => setOnlineMethod(event.target.value)}>
                    {offeredMethods.map(value => <option value={value} key={value}>{value === 'billstack' ? 'BillStack bank transfer' : 'Flutterwave'}</option>)}
                  </select></label>}
                  {selectedMethod === 'billstack' && (billingContact?.ready
                    ? <button type="button" className="an-button an-button-secondary" onClick={() => setEditBillingContact(true)}>Edit saved contact</button>
                    : billingContact ? <a className="an-text-link" href="#owner-contact">Save your owner contact once to continue</a>
                    : <p>Owner contact details are unavailable. Refresh your status to try again.</p>)}
                  <button className="an-button an-button-primary" disabled={busy || (selectedMethod === 'billstack' && (!billingContact?.ready || editBillingContact))}>Pay {monthlyFee('NG')} with {selectedMethod === 'billstack' ? 'BillStack' : 'Flutterwave'}</button>
                </form> : <p>Online payment is temporarily unavailable. Refresh your status and try again.</p>
              ) : (
                <>
                  <p>Payments through MyNITA and Amanata require manual confirmation by an administrator.</p>
                  <div className="an-grid an-grid-two">
                    {payment.recipients.map(recipient => (
                      <div className="an-recipient" key={recipient.method}>
                        <strong>{recipient.method}</strong><span>{recipient.name}</span><b>{recipient.number}</b>
                      </div>
                    ))}
                  </div>
                  <label>Transfer provider<select value={method} onChange={event => setMethod(event.target.value)}><option value="mynita">MyNITA</option><option value="amanata">Amanata</option></select></label>
                  <label>Payment reference<input value={reference} onChange={event => setReference(event.target.value)} maxLength={100} /></label>
                  <button type="button" className="an-button an-button-primary" disabled={busy || reference.trim().length < 3} onClick={() => runPayment('record-transfer', { method, transferReference: reference })}>Submit transfer for review</button>
                </>
              ))}
            </section>
            {dashboard && current && <OperatorPaymentHistory registration={current} />}
            </div>
            {dashboard && current && <div className="an-workspace-form" id="voucher-tools" key={current.id} hidden={visibleWorkspace !== 'voucher-tools'}>
              {isOwner && <><MarketCheckoutSettings registration={current} stagedBatch={marketBatch?.registrationId === current.id ? marketBatch : null} onStagedBatchSaved={() => setMarketBatch(null)} />
              <MarketSettlement registration={current} /></>}
              <OperatorSalesReport registration={current} active={visibleWorkspace === 'voucher-tools'} />
            </div>}
          </div>
        </div>
      </main>
      <PlatformFooter />
    </div>
  );
}
