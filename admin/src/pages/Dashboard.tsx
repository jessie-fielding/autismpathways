import { useEffect, useMemo, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import {
  deleteComment, deletePost, reviewClaim, reviewSubmission, setReportStatus, verifyProvider,
  type AdminData, type Claim, type Provider, type Report, type Submission,
} from '../api';

type TabId = 'reports' | 'submissions' | 'providers' | 'claims';

interface Props {
  data: AdminData;
  setData: Dispatch<SetStateAction<AdminData | null>>;
  refresh: () => Promise<void>;
  loadError: string;
  lastLoaded: Date | null;
  onSignOut: () => void;
}

const when = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '' : d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
};
const newestFirst = <T,>(list: T[], key: (x: T) => string | undefined) =>
  [...list].sort((a, b) => (key(b) || '').localeCompare(key(a) || ''));

// What counts as "waiting on you" in each tab.
const reportOpen = (r: Report) => !r.status || r.status === 'open';
const submissionOpen = (s: Submission) => s.status === 'pending_review';
const providerOpen = (p: Provider) => p.verificationStatus === 'pending_review';
const claimOpen = (c: Claim) => !c.status || c.status === 'pending' || c.status === 'pending_review';

/** Every other field the backend stored, so nothing is hidden from review. */
function MoreDetails({ item, skip }: { item: Record<string, any>; skip: string[] }) {
  const rows = Object.entries(item).filter(([k, v]) =>
    !skip.includes(k) && v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && v.length === 0));
  if (rows.length === 0) return null;
  return (
    <details className="more">
      <summary>More details</summary>
      <dl className="kv">
        {rows.map(([k, v]) => (
          <div key={k} style={{ display: 'contents' }}>
            <dt>{k}</dt>
            <dd>{typeof v === 'object' ? JSON.stringify(v) : String(v)}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

function Pill({ kind, children }: { kind: 'wait' | 'good' | 'bad' | 'off'; children: ReactNode }) {
  return <span className={`pill ${kind}`}>{children}</span>;
}

export default function Dashboard({ data, setData, refresh, loadError, lastLoaded, onSignOut }: Props) {
  const [tab, setTab] = useState<TabId>('reports');
  const [showDone, setShowDone] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [actionError, setActionError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const counts = useMemo(() => ({
    reports: data.reports.filter(reportOpen).length,
    submissions: data.submissions.filter(submissionOpen).length,
    providers: data.providers.filter(providerOpen).length,
    claims: data.claims.filter(claimOpen).length,
  }), [data]);
  const total = counts.reports + counts.submissions + counts.providers + counts.claims;

  // Put the waiting count in the browser tab so it is visible from another tab.
  useEffect(() => {
    document.title = total > 0 ? `(${total}) Autism Pathways Admin` : 'Autism Pathways Admin';
  }, [total]);

  /** Run one admin action, then apply the change locally if the server accepted it. */
  const act = async (id: string, call: () => Promise<unknown>, apply: (d: AdminData) => AdminData) => {
    setBusyId(id);
    setActionError('');
    try {
      await call();
      setData((d) => (d ? apply(d) : d));
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'That did not save. Please try again.');
    } finally {
      setBusyId('');
    }
  };

  const manualRefresh = async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  };

  const TABS: { id: TabId; label: string }[] = [
    { id: 'reports', label: 'Safe Space reports' },
    { id: 'submissions', label: 'Provider submissions' },
    { id: 'providers', label: 'Provider verification' },
    { id: 'claims', label: 'Listing claims' },
  ];

  // ── Reports ────────────────────────────────────────────────────────────────
  const renderReports = () => {
    const list = newestFirst(data.reports, (r) => r.reportedAt).filter((r) => showDone || reportOpen(r));
    if (list.length === 0) return <div className="empty">No reports waiting for review.</div>;
    return list.map((r) => {
      const postId = r.postId || r.snapshot?.postId || (r.type === 'post' ? r.contentId : '');
      // Older reports have no snapshot; for posts, fall back to the live post.
      const live = r.type === 'post' ? data.posts.find((p) => p.id === r.contentId) : undefined;
      const title = r.snapshot?.title || live?.title;
      const body = r.snapshot?.body || live?.body;
      const author = r.snapshot?.authorDisplay || live?.authorDisplay;
      const open = reportOpen(r);
      const close = (status: 'resolved' | 'dismissed') => (d: AdminData): AdminData => ({
        ...d, reports: d.reports.map((x) => (x.id === r.id ? { ...x, status } : x)),
      });
      const canRemove = r.type === 'post' ? !!postId : !!(postId && r.contentId);
      const remove = () => {
        if (!window.confirm(`Remove this ${r.type} from Safe Space? This cannot be undone.`)) return;
        act(
          r.id,
          async () => {
            if (r.type === 'post') await deletePost(postId);
            else await deleteComment(postId, r.contentId);
            await setReportStatus(r.id, 'resolved');
          },
          (d) => ({
            ...close('resolved')(d),
            posts: r.type === 'post' ? d.posts.filter((p) => p.id !== postId) : d.posts,
          }),
        );
      };
      return (
        <div key={r.id} className={`item ${open ? '' : 'done'}`}>
          <div className="item-head">
            <div>
              <h3>Reported {r.type}{title ? `: ${title}` : ''}</h3>
              <div className="item-meta">
                {when(r.reportedAt)}{author ? ` · written by ${author}` : ''}{r.reason ? ` · reason: ${r.reason}` : ''}
              </div>
            </div>
            {open ? <Pill kind="wait">Needs review</Pill>
              : <Pill kind={r.status === 'resolved' ? 'good' : 'off'}>{r.status === 'resolved' ? 'Resolved' : 'Dismissed'}</Pill>}
          </div>
          {body
            ? <div className="item-body quote">{body}</div>
            : <div className="item-body muted">
                The reported text was not saved with this report{r.type === 'post' ? ' and the post no longer exists.' : '. Open the post in the app to read the comment.'}
              </div>}
          {open && (
            <div className="item-actions">
              {canRemove && (
                <button className="btn btn-sm btn-danger" disabled={busyId === r.id} onClick={remove}>
                  Remove {r.type}
                </button>
              )}
              <button className="btn btn-sm btn-ghost" disabled={busyId === r.id}
                onClick={() => act(r.id, () => setReportStatus(r.id, 'dismissed'), close('dismissed'))}>
                Dismiss, content is fine
              </button>
            </div>
          )}
          <MoreDetails item={r} skip={['id', 'type', 'reason', 'reportedAt', 'status', 'snapshot']} />
        </div>
      );
    });
  };

  // ── Provider submissions (sent in by parents) ──────────────────────────────
  const renderSubmissions = () => {
    const list = newestFirst(data.submissions, (s) => s.submittedAt).filter((s) => showDone || submissionOpen(s));
    if (list.length === 0) return <div className="empty">No provider submissions waiting for review.</div>;
    return list.map((s) => {
      const open = submissionOpen(s);
      const decide = (status: 'approved' | 'declined') =>
        act(s.id, () => reviewSubmission(s.id, status), (d) => ({
          ...d, submissions: d.submissions.map((x) => (x.id === s.id ? { ...x, status } : x)),
        }));
      return (
        <div key={s.id} className={`item ${open ? '' : 'done'}`}>
          <div className="item-head">
            <div>
              <h3>{s.providerName}</h3>
              <div className="item-meta">
                {[s.providerType, s.specialty, s.state].filter(Boolean).join(' · ')}
              </div>
              <div className="item-meta">
                Submitted {when(s.submittedAt)}{s.submittedBy ? ` by ${s.submittedBy}` : ''}
              </div>
            </div>
            {open ? <Pill kind="wait">Needs review</Pill>
              : <Pill kind={s.status === 'approved' ? 'good' : 'bad'}>{s.status === 'approved' ? 'Approved' : 'Declined'}</Pill>}
          </div>
          {s.description && <div className="item-body">{s.description}</div>}
          {(s.phone || s.website) && (
            <div className="item-meta" style={{ marginTop: 8 }}>
              {[s.phone, s.website].filter(Boolean).join(' · ')}
            </div>
          )}
          {open && (
            <div className="item-actions">
              <button className="btn btn-sm" disabled={busyId === s.id} onClick={() => decide('approved')}>
                Approve and add to directory
              </button>
              <button className="btn btn-sm btn-ghost" disabled={busyId === s.id} onClick={() => decide('declined')}>
                Decline
              </button>
            </div>
          )}
          <MoreDetails item={s} skip={['id', 'providerName', 'providerType', 'specialty', 'state', 'submittedAt', 'submittedBy', 'status', 'description', 'phone', 'website']} />
        </div>
      );
    });
  };

  // ── Provider verification (providers who registered themselves) ────────────
  const renderProviders = () => {
    const list = newestFirst(data.providers, (p) => p.registeredAt).filter((p) => showDone || providerOpen(p));
    if (list.length === 0) return <div className="empty">No providers waiting for verification.</div>;
    return list.map((p) => {
      const open = providerOpen(p);
      const decide = (verificationStatus: 'verified' | 'rejected') =>
        act(p.id, () => verifyProvider(p.id, verificationStatus), (d) => ({
          ...d, providers: d.providers.map((x) => (x.id === p.id ? { ...x, verificationStatus } : x)),
        }));
      const st = p.verificationStatus || 'unverified';
      return (
        <div key={p.id} className={`item ${open ? '' : 'done'}`}>
          <div className="item-head">
            <div>
              <h3>{p.practiceName || p.providerName || 'Unnamed provider'}</h3>
              <div className="item-meta">
                {[p.practiceName && p.providerName, p.specialty, p.state].filter(Boolean).join(' · ')}
              </div>
              <div className="item-meta">
                {p.userEmail || 'No email on file'}{p.registeredAt ? ` · registered ${when(p.registeredAt)}` : ''}
                {p.openToConnect ? ' · open to connect' : ''}
              </div>
            </div>
            {st === 'pending_review' ? <Pill kind="wait">Credentials to check</Pill>
              : st === 'verified' ? <Pill kind="good">Verified</Pill>
              : st === 'rejected' ? <Pill kind="bad">Rejected</Pill>
              : <Pill kind="off">No credentials sent</Pill>}
          </div>
          {st !== 'verified' && st !== 'rejected' && (
            <div className="item-actions">
              <button className="btn btn-sm" disabled={busyId === p.id} onClick={() => decide('verified')}>
                Mark verified
              </button>
              <button className="btn btn-sm btn-ghost" disabled={busyId === p.id} onClick={() => decide('rejected')}>
                Reject
              </button>
            </div>
          )}
          <MoreDetails item={p} skip={['id', 'providerName', 'practiceName', 'specialty', 'state', 'userEmail', 'registeredAt', 'openToConnect', 'verificationStatus']} />
        </div>
      );
    });
  };

  // ── Claims on existing listings ────────────────────────────────────────────
  const renderClaims = () => {
    const list = newestFirst(data.claims, (c) => c.submittedAt || c.createdAt).filter((c) => showDone || claimOpen(c));
    if (list.length === 0) return <div className="empty">No listing claims waiting for review.</div>;
    return list.map((c) => {
      const open = claimOpen(c);
      const decide = (status: 'approved' | 'denied') =>
        act(c.id, () => reviewClaim(c.id, status), (d) => ({
          ...d, claims: d.claims.map((x) => (x.id === c.id ? { ...x, status } : x)),
        }));
      return (
        <div key={c.id} className={`item ${open ? '' : 'done'}`}>
          <div className="item-head">
            <div>
              <h3>{c.listingName || c.listingId || 'Listing claim'}</h3>
              <div className="item-meta">
                {[c.claimantName, c.claimantEmail || c.userEmail].filter(Boolean).join(' · ')}
                {(c.submittedAt || c.createdAt) ? ` · ${when(c.submittedAt || c.createdAt)}` : ''}
              </div>
            </div>
            {open ? <Pill kind="wait">Needs review</Pill>
              : <Pill kind={c.status === 'approved' ? 'good' : 'bad'}>{c.status === 'approved' ? 'Approved' : 'Denied'}</Pill>}
          </div>
          {c.verificationInfo && (
            <div className="item-body quote">
              {typeof c.verificationInfo === 'string' ? c.verificationInfo : JSON.stringify(c.verificationInfo, null, 2)}
            </div>
          )}
          {open && (
            <div className="item-actions">
              <button className="btn btn-sm" disabled={busyId === c.id} onClick={() => decide('approved')}>Approve claim</button>
              <button className="btn btn-sm btn-ghost" disabled={busyId === c.id} onClick={() => decide('denied')}>Deny</button>
            </div>
          )}
          <MoreDetails item={c} skip={['id', 'status', 'listingName', 'claimantEmail', 'submittedAt', 'verificationInfo']} />
        </div>
      );
    });
  };

  return (
    <div className="shell">
      <div className="topbar">
        <div className="topbar-brand">
          <img src="/logo-icon.png" alt="" width={30} height={30} style={{ borderRadius: 9 }} />
          Autism Pathways Admin
        </div>
        <div className="topbar-user">
          <button className="link-btn" onClick={onSignOut}>Sign out</button>
        </div>
      </div>

      <div className="container wide">
        <div className="welcome">
          <h2>{total === 0 ? 'Nothing waiting on you' : `${total} ${total === 1 ? 'item needs' : 'items need'} review`}</h2>
          <div className="statusline" style={{ marginTop: 6 }}>
            <span>{lastLoaded ? `Checked ${lastLoaded.toLocaleTimeString([], { timeStyle: 'short' })}, rechecks every minute` : ''}</span>
            <button className="link-btn" onClick={manualRefresh} disabled={refreshing}>
              {refreshing ? 'Checking…' : 'Check now'}
            </button>
          </div>
          {loadError && <div className="banner">Could not refresh just now ({loadError}). Showing the last loaded data.</div>}
        </div>

        <div className="tabs" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id}
              className={`tab ${tab === t.id ? 'active' : ''}`} onClick={() => { setTab(t.id); setActionError(''); }}>
              {t.label}
              <span className={`count ${counts[t.id] === 0 ? 'zero' : ''}`}>{counts[t.id]}</span>
            </button>
          ))}
        </div>

        <div className="filter-row">
          <label>
            <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} />
            Show already reviewed
          </label>
        </div>

        {actionError && <div className="error">{actionError}</div>}

        {tab === 'reports' && renderReports()}
        {tab === 'submissions' && renderSubmissions()}
        {tab === 'providers' && renderProviders()}
        {tab === 'claims' && renderClaims()}
      </div>
    </div>
  );
}
