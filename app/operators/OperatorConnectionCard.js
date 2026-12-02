'use client';

import { useState } from 'react';
import { NetworkIcon } from '../components/Icons';

export default function OperatorConnectionCard({ registration, online, prepare, refresh }) {
  const [script, setScript] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const selfService = registration.router?.onboarding_status === 'operator_polling';
  const canPrepare = !registration.verified_at || (selfService && !online);

  async function createSetup() {
    setBusy(true);
    setError('');
    setMessage('');
    try { setScript((await prepare()).script); }
    catch (problem) { setError(problem.message); }
    finally { setBusy(false); }
  }

  return <section className="an-card an-form-card" id="connection" aria-labelledby="owner-connection-title">
    <div className="an-card-heading an-owner-section-heading">
      <span className="an-icon-tile"><NetworkIcon size={21} /></span>
      <div><h2 id="owner-connection-title">Router connection</h2><p>{registration.details.routerName}</p></div>
      <span className={`an-owner-status${online ? ' an-owner-status-good' : ''}`}>{online ? 'Online' : registration.verified_at ? 'Offline' : registration.connectionPrepared ? 'Waiting for router' : 'Not connected'}</span>
    </div>
    {registration.router?.last_seen_at && <p>Last seen {new Date(registration.router.last_seen_at).toLocaleString()}.</p>}
    {canPrepare && <>
      {!script && <p>Connect a MikroTik running RouterOS 7 from WinBox. The setup adds a scheduled connection check and leaves your hotspot and firewall settings in place.</p>}
      <div className="an-actions">
        {!script && <button type="button" className="an-button an-button-primary" disabled={busy} onClick={createSetup}>{busy ? 'Preparing setup…' : registration.connectionPrepared ? 'Generate new setup command' : 'Connect this router'}</button>}
        <button type="button" className="an-button an-button-secondary" onClick={refresh}>Check connection</button>
      </div>
      {script && <div className="an-form-card">
        <ol className="an-owner-setup-steps">
          <li>Sign in to this MikroTik in WinBox and open <strong>New Terminal</strong>.</li>
          <li>Copy the entire command below, paste it into the terminal, and press Enter.</li>
          <li>Return here to see the router come online.</li>
        </ol>
        <button type="button" className="an-button an-button-primary" onClick={async () => {
          try { await navigator.clipboard.writeText(script); setMessage('Setup command copied.'); }
          catch { setMessage('Select and copy the command below.'); }
        }}>Copy setup command</button>
        <pre tabIndex={0} className="an-owner-script" aria-label="Private MikroTik setup command">{script}</pre>
        <p className="an-note">Keep this command private. If the terminal reports an HTTPS error, check the router’s internet connection, clock, and trusted certificates.</p>
      </div>}
    </>}
    {message && <p role="status">{message}</p>}
    {error && <p className="an-form-error" role="alert">{error}</p>}
  </section>;
}
