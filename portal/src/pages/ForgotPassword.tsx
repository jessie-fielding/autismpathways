import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiForgotPassword, apiConfirmForgotPassword } from '../api';
import BrandMark from '../components/BrandMark';

export default function ForgotPassword() {
  const navigate = useNavigate();
  const [step, setStep] = useState<'request' | 'reset'>('request');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const sendCode = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await apiForgotPassword(email.trim());
      setStep('reset');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send a reset code.');
    } finally {
      setBusy(false);
    }
  };

  const resetPassword = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await apiConfirmForgotPassword(email.trim(), code.trim(), password);
      setDone(true);
      setTimeout(() => navigate('/login', { replace: true }), 2200);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reset your password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="brand">
          <BrandMark />
          <h1>Reset your password</h1>
          <p>Autism Pathways Provider Portal</p>
        </div>

        {error && <div className="error">{error}</div>}

        {done ? (
          <p className="muted" style={{ textAlign: 'center' }}>
            Your password has been reset. Taking you to sign in…
          </p>
        ) : step === 'request' ? (
          <>
            <p className="muted" style={{ fontSize: 14, marginBottom: 16 }}>
              Enter the email you use for your provider account. If we find it, we will email you a
              6-digit code to set a new password.
            </p>
            <form onSubmit={sendCode}>
              <div className="field">
                <label htmlFor="email">Email</label>
                <input
                  id="email"
                  className="input"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@yourpractice.com"
                  required
                />
              </div>
              <button className="btn" type="submit" disabled={busy || !email}>
                {busy ? 'Sending…' : 'Send reset code'}
              </button>
            </form>
          </>
        ) : (
          <>
            <p className="muted" style={{ fontSize: 14, marginBottom: 16 }}>
              We sent a 6-digit code to <strong>{email}</strong>. Enter it below with your new
              password. The code can take a minute to arrive, and do check your spam folder.
            </p>
            <form onSubmit={resetPassword}>
              <div className="field">
                <label htmlFor="code">6-digit code</label>
                <input
                  id="code"
                  className="input"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="123456"
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="password">New password</label>
                <input
                  id="password"
                  className="input"
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 8 characters, letters and numbers"
                  required
                />
              </div>
              <button className="btn" type="submit" disabled={busy || !code || !password}>
                {busy ? 'Resetting…' : 'Set new password'}
              </button>
            </form>
            <p className="muted" style={{ fontSize: 13, textAlign: 'center', marginTop: 14 }}>
              Did not get a code?{' '}
              <button
                type="button"
                onClick={sendCode as unknown as () => void}
                disabled={busy}
                style={{
                  background: 'none', border: 'none', padding: 0, font: 'inherit',
                  color: '#7C5CBF', textDecoration: 'underline', cursor: busy ? 'default' : 'pointer',
                }}
              >
                Resend it
              </button>
            </p>
          </>
        )}

        <p className="muted" style={{ fontSize: 13, textAlign: 'center', marginTop: 18 }}>
          Remembered it? <Link to="/login">Back to sign in</Link>
        </p>
      </div>
    </div>
  );
}
