import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import { getProviderMe, saveProvider, uploadListingPhoto, type ProviderProfile } from '../api';
import { track } from '../analytics';

const EMPTY: ProviderProfile = {
  providerName: '', practiceName: '', specialty: '', state: '', city: '', county: '',
  email: '', phone: '', website: '', bio: '', hoursText: '', agesServed: '',
  languages: [], insurances: [], acceptingNew: true, medicaidAccepted: false,
  telehealth: false, openToConnect: false, logoUrl: null, bannerUrl: null, audiences: ['autism'],
};

function Field({ label, value, onChange, placeholder, full, type = 'text' }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string; full?: boolean; type?: string;
}) {
  return (
    <div className={`field${full ? ' full' : ''}`} style={{ marginBottom: 0 }}>
      <label>{label}</label>
      <input className="input" type={type} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

function Toggle({ title, sub, checked, onChange }: { title: string; sub: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="toggle-row">
      <div className="tl"><b>{title}</b><span>{sub}</span></div>
      <label className="switch">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span className="slider" />
      </label>
    </div>
  );
}

// One photo slot: shows the current photo (or a placeholder), and uploads a new one.
function PhotoSlot({ kind, title, hint, url, onChange }: {
  kind: 'logo' | 'banner'; title: string; hint: string; url: string | null | undefined; onChange: (url: string | null) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inputId = `photo-${kind}`;
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    setBusy(true);
    try {
      onChange(await uploadListingPhoto(file, kind));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not upload that image.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={`photo-slot ${kind}`}>
      <div className="photo-preview">
        {url ? <img src={url} alt={`Current ${title.toLowerCase()}`} /> : <span>{kind === 'logo' ? 'No logo yet' : 'No banner photo yet'}</span>}
      </div>
      <div className="photo-meta">
        <b>{title}</b>
        <span>{hint}</span>
        <div className="photo-actions">
          <label htmlFor={inputId} className={`btn btn-ghost btn-inline photo-btn${busy ? ' disabled' : ''}`}>
            {busy ? 'Uploading…' : url ? 'Replace' : 'Upload'}
          </label>
          <input id={inputId} className="photo-input" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy}
            onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
          {url && !busy && <button type="button" className="link-btn" onClick={() => onChange(null)}>Remove</button>}
        </div>
        {error && <div className="photo-error" role="alert">{error}</div>}
      </div>
    </div>
  );
}

export default function Listing() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState<ProviderProfile>(EMPTY);
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [langText, setLangText] = useState('');
  const [insText, setInsText] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ kind: 'ok' | 'err'; msg: string } | null>(null);
  const [verification, setVerification] = useState('unverified');

  useEffect(() => {
    getProviderMe()
      .then((p) => {
        if (p) {
          setForm({ ...EMPTY, ...p });
          setDeviceId(p.deviceId || null);
          setLangText((p.languages || []).join(', '));
          setInsText((p.insurances || []).join(', '));
          setVerification(p.verificationStatus || 'unverified');
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const set = (k: keyof ProviderProfile) => (v: any) => setForm((f) => ({ ...f, [k]: v }));

  // Audiences are a multi-select: a provider can serve one or more apps.
  const audOn = (a: string) => (form.audiences || []).includes(a);
  const setAud = (a: string) => (on: boolean) => setForm((f) => ({
    ...f,
    audiences: on
      ? Array.from(new Set([...(f.audiences || []), a]))
      : (f.audiences || []).filter((x) => x !== a),
  }));

  const onSave = async () => {
    setStatus(null);
    if (!form.providerName.trim() || !form.specialty.trim()) {
      setStatus({ kind: 'err', msg: 'Provider name and specialty are required.' });
      return;
    }
    setSaving(true);
    try {
      const toList = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);
      await saveProvider({
        ...form,
        logoUrl: form.logoUrl || '',
        bannerUrl: form.bannerUrl || '',
        deviceId: deviceId || `web_${user?.sub || ''}`,
        languages: toList(langText),
        insurances: toList(insText),
      });
      track('provider_listing_saved', {
        has_logo: !!form.logoUrl,
        has_banner: !!form.bannerUrl,
        open_to_connect: !!form.openToConnect,
        has_bio: !!(form.bio || '').trim(),
      });
      setStatus({ kind: 'ok', msg: 'Saved! Your listing is up to date.' });
    } catch (e) {
      setStatus({ kind: 'err', msg: e instanceof Error ? e.message : 'Could not save.' });
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="center muted">Loading your listing…</div>;

  const vLabel = verification === 'verified' ? '✓ Verified' : verification === 'pending_review' ? '⏳ Pending review' : 'Not yet verified';
  const vClass = verification === 'verified' ? 'verified' : verification === 'pending_review' ? 'pending' : 'unverified';

  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-brand"><span className="dot">🧩</span><span>Provider Portal</span></div>
        <div className="topbar-user"><span>{user?.email}</span></div>
      </header>

      <div className="container">
        <div className="page-head">
          <h2>Your listing</h2>
          <button className="back-link" onClick={() => navigate('/')}>← Dashboard</button>
        </div>
        <p className="page-sub">This is how families find you in the Autism Pathways directory.</p>
        <span className={`vbadge ${vClass}`}>{vLabel}</span>

        <div className="section">
          <div className="section-label">Photos</div>
          <p className="hint" style={{ marginTop: -8, marginBottom: 14 }}>
            These appear on your card and profile in the app. Remember to save your listing after uploading.
          </p>
          <PhotoSlot kind="logo" title="Logo" hint="Square works best, at least 400 by 400. JPG, PNG or WebP, up to 5 MB."
            url={form.logoUrl} onChange={set('logoUrl')} />
          <PhotoSlot kind="banner" title="Banner photo" hint="A wide photo of your space or team, around 1200 by 500. Avoid photos of children or clients."
            url={form.bannerUrl} onChange={set('bannerUrl')} />
        </div>

        <div className="section">
          <div className="section-label">Basics</div>
          <div className="form-grid">
            <Field label="Provider name *" value={form.providerName} onChange={set('providerName')} placeholder="Dr. Jane Smith" />
            <Field label="Specialty *" value={form.specialty} onChange={set('specialty')} placeholder="Developmental Pediatrics" />
            <Field label="Practice name" value={form.practiceName || ''} onChange={set('practiceName')} placeholder="Bright Steps Pediatric Therapy" full />
          </div>
        </div>

        <div className="section">
          <div className="section-label">Location</div>
          <div className="form-grid">
            <Field label="State" value={form.state || ''} onChange={set('state')} placeholder="TX" />
            <Field label="City" value={form.city || ''} onChange={set('city')} placeholder="Springfield" />
            <Field label="County" value={form.county || ''} onChange={set('county')} placeholder="Lincoln" full />
          </div>
        </div>

        <div className="section">
          <div className="section-label">Contact</div>
          <div className="form-grid">
            <Field label="Phone" value={form.phone || ''} onChange={set('phone')} placeholder="(555) 123-4567" type="tel" />
            <Field label="Email" value={form.email || ''} onChange={set('email')} placeholder="intake@yourpractice.com" type="email" />
            <Field label="Website" value={form.website || ''} onChange={set('website')} placeholder="https://…" full />
          </div>
        </div>

        <div className="section">
          <div className="section-label">Practice details</div>
          <div className="form-grid">
            <Field label="Ages served" value={form.agesServed || ''} onChange={set('agesServed')} placeholder="2–17 years" />
            <Field label="Hours" value={form.hoursText || ''} onChange={set('hoursText')} placeholder="Mon–Fri, 9am–5pm" />
            <div className="field full" style={{ marginBottom: 0 }}>
              <label>Languages</label>
              <input className="input" value={langText} onChange={(e) => setLangText(e.target.value)} placeholder="English, Spanish" />
              <div className="hint">Separate with commas.</div>
            </div>
            <div className="field full" style={{ marginBottom: 0 }}>
              <label>Insurances accepted</label>
              <input className="input" value={insText} onChange={(e) => setInsText(e.target.value)} placeholder="Medicaid, Aetna, BCBS" />
              <div className="hint">Separate with commas.</div>
            </div>
          </div>
        </div>

        <div className="section">
          <div className="section-label">Which families do you serve?</div>
          <Toggle title="Autism families" sub="Appears in Autism Pathways" checked={audOn('autism')} onChange={setAud('autism')} />
          <Toggle title="Broader disability" sub="Appears in Disability Pathways" checked={audOn('disability')} onChange={setAud('disability')} />
          <Toggle title="Adults with disabilities" sub="Appears in Adult Pathways" checked={audOn('adult')} onChange={setAud('adult')} />
        </div>

        <div className="section">
          <div className="section-label">What you offer</div>
          <Toggle title="Accepting new patients" sub="Show families you have availability" checked={!!form.acceptingNew} onChange={set('acceptingNew')} />
          <Toggle title="Medicaid accepted" sub="Families can filter for this" checked={!!form.medicaidAccepted} onChange={set('medicaidAccepted')} />
          <Toggle title="Telehealth available" sub="You offer virtual visits" checked={!!form.telehealth} onChange={set('telehealth')} />
          <Toggle title="Open to connection requests" sub="Let families send you warm intake leads (paid feature)" checked={!!form.openToConnect} onChange={set('openToConnect')} />
        </div>

        <div className="section">
          <div className="section-label">About</div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label>Short bio</label>
            <textarea className="input textarea" value={form.bio || ''} onChange={(e) => set('bio')(e.target.value)} placeholder="A warm sentence or two about your practice and approach…" />
          </div>
        </div>

        <div className="save-bar">
          {status && <span className={`status ${status.kind}`}>{status.msg}</span>}
          <button className="btn btn-inline" onClick={onSave} disabled={saving}>
            {saving ? 'Saving…' : 'Save listing'}
          </button>
        </div>
      </div>
    </div>
  );
}
