'use client';

import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { createPaymentHeaders } from '../../lib/payment-client';
import { DownloadIcon, TicketIcon } from '../components/Icons';

const presets = [
  { title: '1 hour', minutes: 60, megabytes: 0 },
  { title: '24 hours', minutes: 1440, megabytes: 0 },
  { title: '1 GB pass', minutes: 10080, megabytes: 1000 },
];
const failureMessages = {
  hotspot_required: 'Enable a Hotspot on this router, then retry this batch.',
  voucher_failed: 'RouterOS stopped while adding vouchers. Check the Hotspot configuration, then retry this batch.',
};

async function voucherRequest(id, body, signal) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Sign in to manage vouchers.');
  const response = await fetch(`/api/operators/vouchers?router=${encodeURIComponent(id)}`, {
    signal, headers: createPaymentHeaders(session.access_token),
    ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Could not load vouchers.');
  return data;
}

function downloadCodes(batch) {
  const csv = ['username,password', ...batch.codes.map(code => `${code},${code}`)].join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `african-network-vouchers-${batch.id.slice(0, 8)}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function printCodes(batch) {
  const printWindow = window.open('', '_blank', 'popup');
  if (!printWindow) return false;
  printWindow.opener = null;
  const doc = printWindow.document;
  doc.title = 'African Network Wi-Fi vouchers';
  const style = doc.createElement('style');
  style.textContent = 'body{font:16px system-ui;margin:26px}main{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}article{border:1px dashed #63786d;border-radius:8px;padding:12px;break-inside:avoid}p{margin:5px 0}strong{font-family:monospace}';
  doc.head.append(style);
  const heading = doc.createElement('h1');
  heading.textContent = batch.title;
  const grid = doc.createElement('main');
  batch.codes.forEach(code => {
    const ticket = doc.createElement('article');
    const name = doc.createElement('p');
    const details = doc.createElement('p');
    const value = doc.createElement('strong');
    name.textContent = 'African Network Wi-Fi pass';
    details.textContent = 'Username and password';
    value.textContent = code;
    ticket.append(name, details, value);
    grid.append(ticket);
  });
  doc.body.append(heading, grid);
  printWindow.print();
  return true;
}

export default function OperatorVouchers({ registration, active, onStageForMarket }) {
  const [fields, setFields] = useState({ ...presets[0], count: 5 });
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);
  const [requestId, setRequestId] = useState('');
  const id = registration.id;
  const canQueue = Boolean(data?.syncAt) && Date.parse(registration.paid_until) > Date.now();
  const registrationType = registration.router?.onboarding_status;

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    async function refresh() {
      try {
        const result = await voucherRequest(id, null, controller.signal);
        if (!controller.signal.aborted) setData(result);
      } catch (problem) {
        if (!controller.signal.aborted) setError(problem.message);
      }
    }
    refresh();
    const timer = setInterval(refresh, 12000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [id, active, revision]);

  function update(fieldsToApply) {
    setFields(current => ({ ...current, ...fieldsToApply }));
    setRequestId('');
  }

  async function generate(event) {
    event.preventDefault();
    if (!canQueue || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    const batch = requestId || crypto.randomUUID();
    setRequestId(batch);
    try {
      await voucherRequest(id, { router: id, batch, title: fields.title, seconds: Number(fields.minutes) * 60, megabytes: Number(fields.megabytes), count: Number(fields.count) });
      setRequestId('');
      setNotice('Batch queued. The router will pick it up during its next sync.');
      setRevision(value => value + 1);
    } catch (problem) { setError(problem.message); }
    finally { setBusy(false); }
  }

  async function retryBatch(batch) {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await voucherRequest(id, { action: 'retry', router: id, batch });
      setNotice('Batch queued again.');
      setRevision(value => value + 1);
    } catch (problem) { setError(problem.message); }
    finally { setBusy(false); }
  }

  return <div className="an-workspace-form" id="vouchers">
    <section className="an-card an-form-card" aria-labelledby="generate-vouchers-title">
      <div className="an-card-heading"><span className="an-icon-tile"><TicketIcon size={21} /></span><div>
        <h2 id="generate-vouchers-title">Create Wi-Fi vouchers</h2><p>Choose a plan and send a batch to {registration.details.routerName}.</p>
      </div></div>
      {!registration.verified_at ? <p className="an-note">First, <a href="#connection">connect your router</a>.</p>
        : registrationType !== 'operator_polling' ? <p className="an-note">This router uses staff-managed setup. Use <a href="#voucher-tools">Sales</a> to list voucher codes already configured on it.</p>
          : !data ? <p role="status">Loading voucher tools…</p>
            : !data.syncAt ? <p className="an-note">Run the latest setup command under <a href="#connection">Router</a> to enable voucher sync.</p>
              : !canQueue ? <p className="an-note"><a href="#subscription">Activate your subscription</a> to create voucher batches.</p> :
                <form className="an-form-card" onSubmit={generate}>
                  <div className="an-actions" aria-label="Plan presets">{presets.map(plan => <button type="button" key={plan.title} className="an-button an-button-secondary" disabled={busy} onClick={() => update(plan)}>{plan.title}</button>)}</div>
                  <div className="an-grid an-grid-two">
                    <label>Plan name<input value={fields.title} onChange={event => update({ title: event.target.value })} required maxLength={60} /></label>
                    <label>Connected time (minutes)<input value={fields.minutes} onChange={event => update({ minutes: event.target.value })} type="number" min="5" max="43200" required /></label>
                    <label>Data cap in MB (0 for unlimited)<input value={fields.megabytes} onChange={event => update({ megabytes: event.target.value })} type="number" min="0" max="1000000" required /></label>
                    <label>Number of vouchers<input value={fields.count} onChange={event => update({ count: event.target.value })} type="number" min="1" max="25" required /></label>
                  </div>
                  <p>Time is counted while customers are connected. Vouchers use your Hotspot’s default user profile.</p>
                  <div><button className="an-button an-button-primary" disabled={busy}>{busy ? 'Sending…' : 'Send batch to router'}</button></div>
                </form>}
      {notice && <p role="status" className="an-form-status">{notice}</p>}{error && <p role="alert" className="an-form-error">{error}</p>}
    </section>
    <section className="an-card an-form-card" aria-labelledby="voucher-batches-title">
      <div><h2 id="voucher-batches-title">Voucher batches</h2><p>Print, download, or add ready vouchers to your market stock. Keep online stock separate from vouchers you hand out.</p></div>
      {data?.batches.length === 0 && <p>No voucher batches yet.</p>}
      {data?.batches.map(batch => <article className="an-owner-payment" key={batch.id}>
        <div><strong>{batch.title}</strong><p>{batch.count} vouchers · {batch.duration_seconds / 60} min · {batch.data_bytes ? `${batch.data_bytes / 1000000} MB` : 'Unlimited data'}</p>
          {batch.status === 'failed' && <p>{failureMessages[batch.failure] || failureMessages.voucher_failed}</p>}
          <div className="an-actions">
            {batch.status === 'ready' && <>
              {canQueue && <button type="button" className="an-button an-button-primary" onClick={() => onStageForMarket(batch)}>Add to market stock</button>}
              <button type="button" className="an-button an-button-secondary" onClick={() => downloadCodes(batch)}><DownloadIcon size={16} /> Download CSV</button>
              <button type="button" className="an-button an-button-secondary" onClick={() => { if (!printCodes(batch)) setNotice('Allow pop-ups to open the printable vouchers.'); }}>Print</button>
              <button type="button" className="an-button an-button-secondary" onClick={async () => {
                try { await navigator.clipboard.writeText(batch.codes.join('\n')); setNotice('Voucher codes copied.'); }
                catch { setNotice('Use Download CSV to retrieve the codes.'); }
              }}>Copy codes</button>
            </>}
            {canQueue && batch.status === 'failed' && <button type="button" className="an-button an-button-secondary" disabled={busy} onClick={() => retryBatch(batch.id)}>Retry sync</button>}
            {canQueue && batch.status !== 'queued' && <button type="button" className="an-button an-button-secondary" disabled={busy} onClick={() => {
              update({ title: batch.title, minutes: batch.duration_seconds / 60, megabytes: batch.data_bytes / 1000000, count: batch.count });
              document.getElementById('generate-vouchers-title')?.scrollIntoView({ block: 'center' });
            }}>Use plan again</button>}
          </div>
        </div><span className={`an-owner-status${batch.status === 'ready' ? ' an-owner-status-good' : ''}`}>{batch.status === 'ready' ? 'Ready' : batch.status === 'failed' ? 'Needs attention' : 'Queued'}</span>
      </article>)}
    </section>
  </div>;
}
