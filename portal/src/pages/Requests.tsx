import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import {
  getProviderMe, getReceivedRequests, respondToRequest, type ConnectionRequest,
} from '../api';
import { track } from '../analytics';

function fmtDate(iso: string): string {
  try {
    const d = new Date(iso);
    const days = Math.floor((Date.now() - d.getTime()) / 86400000);
    if (days === 0) return 'Today';
    if (days === 1) return 'Yesterday';
    if (days < 7) return `${days}d ago`;
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  } catch { return ''; }
}

type Tab = 'pending' | 'accepted' | 'declined';

export default function Requests() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [providerId, setProviderId] = useState<string | null>(null);
  const [requests, setRequests] = useState<ConnectionRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [noListing, setNoListing] = useState(false);
  const [tab, setTab] = useState<Tab>('pending');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const me = await getProviderMe();
        if (!me) { setNoListing(true); setLoading(false); return; }
        const pid = me.deviceId || `web_${user?.sub || ''}`;
        setProviderId(pid);
        const reqs = await getReceivedRequests(pid);
        setRequests(reqs);
      } catch {
        setError('Could not load your requests.');
      } finally {
        setLoading(false);
      }
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (r: ConnectionRequest, status: 'accepted' | 'declined') => {
    if (!providerId) return;
    setBusyId(r.id);
    setError('');
    try {
      await respondToRequest(r.id, providerId, status);
      track('provider_lead_responded', { status });
      // Re-fetch so accepted requests come back with contact info revealed.
      const reqs = await getReceivedRequests(providerId);
      setRequests(reqs);
      setTab(status);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update.');
    } finally {
      setBusyId(null);
    }
  };

  const counts = {
    pending: requests.filter((r) => r.status === 'pending').length,
    accepted: requests.filter((r) => r.status === 'accepted').length,
    declined: requests.filter((r) => r.status === 'declined').length,
  };
  const shown = requests.filter((r) => r.status === tab);

  const Shell = ({ children }: { children: React.ReactNode }) => (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-brand"><span className="dot">🧩</span><span>Provider Portal</span></div>
        <div className="topbar-user"><span>{user?.email}</span></div>
      </header>
      <div className="container">
        <div className="page-head">
          <h2>Connection requests</h2>
          <button className="back-link" onClick={() => navigate('/')}>← Dashboard</button>
        </div>
        <p className="page-sub">Warm intake leads from families. Accept to reveal their contact details for your team.</p>
        {children}
      </div>
    </div>
  );

  if (loading) return <div className="center muted">Loading your requests…</div>;

  if (noListing) {
    return (
      <Shell>
        <div className="empty">
          <div className="big">🏥</div>
          <h3>Set up your listing first</h3>
          <p>Once your practice is listed, families can send you connection requests here.</p>
          <button className="btn btn-inline" style={{ marginTop: 16 }} onClick={() => navigate('/listing')}>Go to Your listing</button>
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="tabs">
        {(['pending', 'accepted', 'declined'] as Tab[]).map((t) => (
          <button key={t} className={`tab${tab === t ? ' active' : ''}`} onClick={() => setTab(t)}>
            {t[0].toUpperCase() + t.slice(1)}<span className="count">{counts[t]}</span>
          </button>
        ))}
      </div>

      {error && <div className="error">{error}</div>}

      {shown.length === 0 ? (
        <div className="empty">
          <div className="big">{tab === 'pending' ? '🌱' : '📭'}</div>
          <h3>{tab === 'pending' ? 'No new requests yet' : `No ${tab} requests`}</h3>
          <p>{tab === 'pending' ? 'When a family reaches out, it’ll appear here.' : ''}</p>
        </div>
      ) : (
        shown.map((r) => (
          <div key={r.id} className={`req ${r.status}`}>
            <div className="req-top">
              <span className="req-name">{r.requesterName}</span>
              <span className="req-date">{fmtDate(r.createdAt)}</span>
            </div>

            <div className="req-badges">
              {r.hasMedicaid === true && <span className="pill green">Has Medicaid</span>}
              {r.insurance && <span className="pill">{r.insurance}</span>}
              {r.okOutOfPocket === true && <span className="pill gray">Open to out-of-pocket</span>}
            </div>

            {r.message ? <div className="req-msg">“{r.message}”</div> : null}

            {r.status === 'pending' && (
              <div className="req-actions">
                <button className="btn-accept" disabled={busyId === r.id} onClick={() => act(r, 'accepted')}>
                  {busyId === r.id ? '…' : '✓ Accept'}
                </button>
                <button className="btn-decline" disabled={busyId === r.id} onClick={() => act(r, 'declined')}>
                  Decline
                </button>
              </div>
            )}

            {r.status === 'accepted' && (r.senderEmail || r.requesterPhone) && (
              <div className="req-contact">
                <div className="cl">CONTACT — READY FOR YOUR TEAM</div>
                {r.senderEmail && <a href={`mailto:${r.senderEmail}`}>✉️ {r.senderEmail}</a>}
                {r.requesterPhone && <a href={`tel:${r.requesterPhone}`}>📞 {r.requesterPhone}</a>}
              </div>
            )}
          </div>
        ))
      )}
    </Shell>
  );
}
