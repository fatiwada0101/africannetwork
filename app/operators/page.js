'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRightIcon, GlobeIcon, NetworkIcon, ShieldIcon, WalletIcon, WifiIcon } from '../components/Icons';
import { PlatformFooter, PlatformHeader } from '../components/PlatformShell';
import RouterModelPicker from '../components/RouterModelPicker';
import MarketCheckoutSettings from '../components/MarketCheckoutSettings';
import MarketSettlement from '../components/MarketSettlement';
import { marketCities, monthlyFee, operatorBilling, operatorRegistration } from '../components/operatorRegistration';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { createPaymentHeaders } from '../../lib/payment-client';

const sections = [
  { href: '#registration', name: 'Registration', icon: NetworkIcon },
  { href: '#marketplace', name: 'Public profile', icon: GlobeIcon },
  { href: '#subscription', name: 'Subscription', icon: WalletIcon },
];

export default function OperatorPage() {
  const { user, loading } = useAuth();
  const [fields, setFields] = useState({ country: 'NG' });
  const [registrations, setRegistrations] = useState([]);
  const [selected, setSelected] = useState('');
  const [method, setMethod] = useState('mynita');
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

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
    const returnedReference = new URLSearchParams(window.location.search).get('tx_ref');
    const returnedRegistration = list.find(item => item.operator_payments?.some(payment => payment.reference === returnedReference));
    setSelected(current => list.some(item => item.id === current) ? current : returnedRegistration?.id || list[0]?.id || '');
  }

  useEffect(() => {
    if (!user?.id) {
      setRegistrations([]);
      setSelected('');
      return;
    }
    const controller = new AbortController();
    api(null, controller.signal).then(result => showRegistrations(result.registrations)).catch(error => {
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
      setNotice('Registration submitted. The African Network team will verify the router before payment opens.');
    } catch (validationError) {
      setError(validationError.message);
    } finally {
      setBusy(false);
    }
  }

  async function runPayment(action, extra = {}) {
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
        setNotice(action === 'verify-payment' ? 'Payment confirmed.' : action === 'record-transfer' ? 'Transfer submitted for admin review.' : 'Refresh or check the pending payment below.');
      }
      showRegistrations((await api()).registrations);
    } catch (problem) {
      setError(problem.message);
    } finally {
      setBusy(false);
    }
  }

  const current = registrations.find(item => item.id === selected);
  const registrationRegion = operatorBilling[fields.country];
  const country = current?.country || fields.country;
  const payment = operatorBilling[country];
  const pending = current?.operator_payments?.find(item => item.status === 'pending');
  const renewalOpen = !current?.paid_until || Date.parse(current.paid_until) <= Date.now() + 7 * 86400000;
  const inputProps = name => ({ name, value: fields[name] || '', onChange: change });

  return (
    <div className="an-site">
      <PlatformHeader />
      <main className="an-container an-inner-page">
        <section className="an-operator-hero" aria-labelledby="operator-title">
          <div>
            <p className="an-eyebrow">Operator workspace</p>
            <h1 id="operator-title">Bring your MikroTik.<br />Run your voucher business.</h1>
            <p>Register a network, prepare your router for verification, and choose whether customers can find your Wi-Fi in the public market.</p>
          </div>
          <span className="an-operator-hero-icon" aria-hidden="true"><NetworkIcon size={60} /></span>
        </section>

        <div className="an-workspace">
          <aside className="an-workspace-menu an-card">
            <p className="an-eyebrow">Workspace</p>
            <nav aria-label="Operator sections">
              {sections.map(({ href, name, icon: Icon }) => <a key={href} href={href}><Icon size={18} /> {name}</a>)}
              <Link href="/reseller"><ArrowUpRightIcon size={18} /> Reseller portal</Link>
              <Link href="/docs"><ArrowUpRightIcon size={18} /> Developer API</Link>
            </nav>
          </aside>

          <div className="an-workspace-form">
          <form className="an-workspace-form" onSubmit={submitRegistration}>
            <section className="an-card an-form-card" id="registration" aria-labelledby="register-title">
              <div className="an-card-heading">
                <span className="an-icon-tile"><NetworkIcon size={22} /></span>
                <div><h2 id="register-title">Register your network</h2><p>Add your business and MikroTik device details.</p></div>
              </div>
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
              <p className="an-note">Registrations in {registrationRegion.country} use {fields.country === 'NG' ? 'Flutterwave checkout' : 'MyNITA or Amanata, with manual admin verification'} at {monthlyFee(fields.country)} per 30 days. Your account and registration can be created before your first payment.</p>
              <fieldset className="an-fields">
                <legend>MikroTik device</legend>
                <label>Router name<input {...inputProps('routerName')} placeholder="e.g. Ikeja Office" maxLength={100} required /></label>
                <label>Device address<input {...inputProps('deviceAddress')} placeholder="192.168.88.1 or router hostname" maxLength={253} required /></label>
                <RouterModelPicker value={fields.model || ''} onChange={model => setFields(previous => ({ ...previous, model }))} />
                <label>Serial number <span className="an-optional">optional</span><input {...inputProps('serial')} maxLength={100} /></label>
              </fieldset>
              <div className="an-note">
                <ShieldIcon size={20} />
                <p>Admin verifies the device after onboarding it through the existing MikroTik setup tools. Keep router passwords and API keys out of this form.</p>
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

            {user ? <button className="an-button an-button-primary" disabled={busy}>Submit router registration</button>
              : !loading && <Link href="/auth?return=operators" className="an-button an-button-primary">Sign in or create an account</Link>}
            {notice && <p role="status" className="an-form-status">{notice}</p>}
            {error && <p role="alert" className="an-form-error">{error}</p>}

            <section className="an-card an-form-card" id="subscription" aria-labelledby="subscription-title">
              <div className="an-card-heading">
                <span className="an-icon-tile"><WalletIcon size={22} /></span>
                <div><h2 id="subscription-title">Operator subscription</h2><p>{payment.country} · {payment.method}</p></div>
                <div className="an-monthly"><strong>{monthlyFee(country)}</strong><span> / 30 days</span></div>
              </div>
              {registrations.length > 0 && (
                <label>Registered router
                  <select value={selected} onChange={event => { setSelected(event.target.value); setReference(''); }}>
                    {registrations.map(item => <option key={item.id} value={item.id}>{item.details.routerName}</option>)}
                  </select>
                </label>
              )}
              {current ? <p className="an-note">{current.verified_at ? 'Router verified.' : 'Registration received. Awaiting router verification.'}
                {current.paid_until ? ` Subscription ${Date.parse(current.paid_until) > Date.now() ? 'active until' : 'expired on'} ${new Date(current.paid_until).toLocaleDateString()}.` : ''}
                {current.verified_at && !current.paid_until && !pending ? ' Subscription unpaid.' : ''}
              </p> : <p>Submit a router registration to begin.</p>}
              {current && <button type="button" className="an-button an-button-secondary" disabled={busy} onClick={() => runPayment(null)}>Refresh status</button>}
              {current?.verified_at && (pending ? (
                <div className="an-actions">
                  {pending.method === 'flutterwave' ? <>
                    {pending.checkout_url && <a className="an-button an-button-primary" href={pending.checkout_url}>Resume Flutterwave checkout</a>}
                    <button type="button" className="an-button an-button-secondary" disabled={busy} onClick={() => runPayment('verify-payment', { reference: pending.reference })}>Check Flutterwave payment</button>
                  </> : <p>Your transfer {pending.transfer_reference} is awaiting admin review.</p>}
                </div>
              ) : !renewalOpen ? <p>Renewal opens seven days before your plan expires.</p> : country === 'NG' ? (
                <button type="button" className="an-button an-button-primary" disabled={busy} onClick={() => runPayment('start-payment')}>Pay with Flutterwave</button>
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
          </form>
            {current && <div className="an-workspace-form" key={current.id}>
              <MarketCheckoutSettings registration={current} />
              <MarketSettlement registration={current} />
            </div>}
          </div>
        </div>
      </main>
      <PlatformFooter />
    </div>
  );
}
