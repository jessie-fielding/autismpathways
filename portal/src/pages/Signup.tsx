import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import { isStrongPassword, PASSWORD_HINT } from '../api';
import BrandMark from '../components/BrandMark';

export default function Signup() {
  const { signup } = useAuth();
  const navigate = useNavigate();
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [existing, setExisting] = useState(false);
  const [busy, setBusy] = useState(false);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setExisting(false);
    if (!isStrongPassword(password)) {
      setError(`Password needs ${PASSWORD_HINT}.`);
      return;
    }
    setBusy(true);
    try {
      await signup(email.trim(), password, firstName.trim(), lastName.trim());
      // New providers go straight to setting up their listing.
      navigate('/listing', { replace: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not create your account.';
      // A shared account (they already use the family app) is not an error, it is
      // a shortcut: they can be a family user AND a provider with one login.
      if (/already exists/i.test(msg)) setExisting(true);
      else setError(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="brand">
          <BrandMark />
          <h1>Create your provider account</h1>
          <p>Autism Pathways</p>
        </div>

        {error && <div className="error">{error}</div>}

        {existing && (
          <div
            style={{
              background: '#F3EFFA', border: '1px solid #DDD6F3', borderRadius: 12,
              padding: '14px 16px', marginBottom: 16, fontSize: 14, lineHeight: 1.5, color: '#1F1B2D',
            }}
          >
            <strong>Good news, you already have an Autism Pathways account.</strong>
            <p style={{ margin: '6px 0 0' }}>
              You do not need a separate provider account. Just{' '}
              <Link to="/login">sign in</Link> with this email and you can set up your provider
              listing right here, while still using the family app with the same login.
            </p>
            <p style={{ margin: '8px 0 0' }}>
              No password yet (you signed up with Google, Apple, or your phone number)?{' '}
              <Link to="/forgot-password">Set one here</Link>.
            </p>
          </div>
        )}

        <form onSubmit={onSubmit}>
          <div className="form-grid" style={{ marginBottom: 16 }}>
            <div className="field" style={{ marginBottom: 0 }}>
              <label htmlFor="first">First name</label>
              <input id="first" className="input" value={firstName} onChange={(e) => setFirstName(e.target.value)} autoComplete="given-name" />
            </div>
            <div className="field" style={{ marginBottom: 0 }}>
              <label htmlFor="last">Last name</label>
              <input id="last" className="input" value={lastName} onChange={(e) => setLastName(e.target.value)} autoComplete="family-name" />
            </div>
          </div>
          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@yourpractice.com" required />
          </div>
          <div className="field">
            <label htmlFor="password">Password</label>
            <input id="password" className="input" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="8+ chars: upper, lower, number, symbol" required />
          </div>
          <button className="btn" type="submit" disabled={busy || !email || !password}>
            {busy ? 'Creating your account…' : 'Create account'}
          </button>
        </form>

        <p className="muted" style={{ fontSize: 13, textAlign: 'center', marginTop: 18 }}>
          Already have an account? <Link to="/login">Sign in</Link>
        </p>
      </div>
    </div>
  );
}
