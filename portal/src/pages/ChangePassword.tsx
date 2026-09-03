import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiChangePassword, isStrongPassword, PASSWORD_HINT } from '../api';
import BrandMark from '../components/BrandMark';

export default function ChangePassword() {
  const navigate = useNavigate();
  const [oldPassword, setOld] = useState('');
  const [newPassword, setNew] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!isStrongPassword(newPassword)) {
      setError(`New password needs ${PASSWORD_HINT}.`);
      return;
    }
    setBusy(true);
    try {
      await apiChangePassword(oldPassword, newPassword);
      setDone(true);
      setTimeout(() => navigate('/', { replace: true }), 1800);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not change your password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="brand">
          <BrandMark />
          <h1>Change your password</h1>
          <p>Autism Pathways Provider Portal</p>
        </div>

        {error && <div className="error">{error}</div>}

        {done ? (
          <p className="muted" style={{ textAlign: 'center' }}>
            Your password has been updated. Taking you back…
          </p>
        ) : (
          <form onSubmit={onSubmit}>
            <div className="field">
              <label htmlFor="old">Current password</label>
              <input
                id="old"
                className="input"
                type="password"
                autoComplete="current-password"
                value={oldPassword}
                onChange={(e) => setOld(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="new">New password</label>
              <input
                id="new"
                className="input"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNew(e.target.value)}
                placeholder="8+ chars: upper, lower, number, symbol"
                required
              />
            </div>
            <button className="btn" type="submit" disabled={busy || !oldPassword || !newPassword}>
              {busy ? 'Saving…' : 'Update password'}
            </button>
          </form>
        )}

        <p className="muted" style={{ fontSize: 13, textAlign: 'center', marginTop: 18 }}>
          <button
            type="button"
            onClick={() => navigate('/')}
            style={{
              background: 'none', border: 'none', padding: 0, font: 'inherit',
              color: '#7C5CBF', textDecoration: 'underline', cursor: 'pointer',
            }}
          >
            Back to dashboard
          </button>
        </p>
      </div>
    </div>
  );
}
