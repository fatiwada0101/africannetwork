import Link from 'next/link';
import { GlobeIcon, GridIcon, NetworkIcon, ReceiptIcon, TicketIcon } from '../components/Icons';

const destinations = [
  { id: 'overview', label: 'Overview', Icon: GridIcon },
  { id: 'connection', label: 'Router', Icon: NetworkIcon },
  { id: 'vouchers', label: 'Vouchers', Icon: TicketIcon },
  { id: 'voucher-tools', label: 'Sales', Icon: GlobeIcon },
  { id: 'subscription', label: 'Billing', Icon: ReceiptIcon },
];

export function workspaceSection(hash) {
  const id = hash.replace(/^#/, '');
  if (['payments', 'owner-contact'].includes(id)) return 'subscription';
  if (id === 'checkout-settings') return 'voucher-tools';
  return destinations.some(destination => destination.id === id) ? id : 'overview';
}

export function OperatorWorkspaceNav({ section, selected, registrations, changeRouter, isOwner }) {
  return <aside className="an-workbench-nav an-card">
    <label>Active router<select value={selected} onChange={event => changeRouter(event.target.value)}>
      {registrations.map(item => <option key={item.id} value={item.id}>{item.details.routerName}</option>)}
    </select></label>
    <nav className={isOwner ? undefined : 'an-shared-nav'} aria-label="Operator workspace">
      {destinations.filter(({ id }) => isOwner || ['overview','vouchers','voucher-tools'].includes(id)).map(({ id, label, Icon }) => <a key={id} href={`#${id}`} aria-current={section === id ? 'location' : undefined}>
        <Icon size={20} />{label}
      </a>)}
    </nav>
    <Link href="/operators#registration" className="an-text-link">Register another router</Link>
  </aside>;
}

export function OperatorOverview({ registration, online, pending, prepaid, isOwner }) {
  const paid = Date.parse(registration.paid_until) > Date.now();
  const syncing = Boolean(registration.voucher_sync_at);
  const latest = [...(registration.operator_payments || [])].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
  const next = !isOwner ? (registration.role === 'seller' ? ['Open voucher tools','vouchers','Manage vouchers'] : ['Open your reports','voucher-tools','View reports'])
    : pending ? ['Track your subscription payment', 'subscription', 'Check payment']
    : !registration.verified_at && prepaid ? ['Connect your MikroTik', 'connection', 'Connect router']
      : !paid ? ['Activate your subscription', 'subscription', 'Open billing']
        : !syncing ? ['Set up voucher sync', 'connection', 'Open router setup']
          : ['Create a voucher batch', 'vouchers', 'Create vouchers'];
  return <section className="an-workbench-overview" id="overview" aria-label="Router overview">
    <div className="an-workbench-callout">
      <div><p>{registration.details.businessName} · {registration.details.city}</p><h2>{registration.details.routerName}</h2></div>
      <div><p>Next step</p><h3>{next[0]}</h3><a href={`#${next[1]}`} className="an-button an-button-primary">{next[2]}</a></div>
    </div>
    <div className="an-workbench-stats">
      {isOwner ? <>
        <a href="#connection" className="an-card"><NetworkIcon size={20} /><span>Router</span><strong>{online ? 'Online' : registration.verified_at ? 'Offline' : 'Setup needed'}</strong></a>
        <a href="#subscription" className="an-card"><ReceiptIcon size={20} /><span>Subscription</span><strong>{paid ? 'Active' : prepaid ? 'Paid · waiting for router' : pending ? 'Payment pending' : 'Payment due'}</strong></a>
        <a href="#payments" className="an-card"><ReceiptIcon size={20} /><span>Latest payment</span><strong>{latest?.status === 'paid' ? 'Confirmed' : latest?.status === 'pending' ? 'Awaiting confirmation' : latest ? 'Closed' : 'No payments yet'}</strong></a>
      </> : <div className="an-card"><NetworkIcon size={20} /><p>Shared router</p><strong>{registration.role === 'seller' ? 'Seller access' : 'Report viewer access'}</strong></div>}
    </div>
  </section>;
}
