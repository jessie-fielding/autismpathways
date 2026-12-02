import { useCallback, useEffect, useState } from 'react';
import { clearSession, getToken, loadAll, NotAdminError, SessionExpiredError, type AdminData } from './api';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';

type Phase = 'signed-out' | 'loading' | 'ready';

// How often the open dashboard re-checks for new items.
const REFRESH_MS = 60_000;

export default function App() {
  const [phase, setPhase] = useState<Phase>(getToken() ? 'loading' : 'signed-out');
  const [data, setData] = useState<AdminData | null>(null);
  const [notice, setNotice] = useState('');
  const [loadError, setLoadError] = useState('');
  const [lastLoaded, setLastLoaded] = useState<Date | null>(null);

  const signOut = useCallback((message = '') => {
    clearSession();
    setData(null);
    setNotice(message);
    setPhase('signed-out');
  }, []);

  const refresh = useCallback(async () => {
    try {
      const d = await loadAll();
      setData(d);
      setLoadError('');
      setLastLoaded(new Date());
      setPhase('ready');
    } catch (e) {
      if (e instanceof NotAdminError) signOut('That account does not have admin access.');
      else if (e instanceof SessionExpiredError) signOut('Your session expired. Please sign in again.');
      else {
        // Network or server trouble: keep whatever is on screen and say so.
        setLoadError(e instanceof Error ? e.message : 'Could not load.');
        setPhase((p) => (p === 'loading' ? 'ready' : p));
      }
    }
  }, [signOut]);

  useEffect(() => {
    if (phase === 'signed-out') return;
    if (phase === 'loading') refresh();
    const t = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(t);
  }, [phase, refresh]);

  if (phase === 'signed-out') {
    return <Login notice={notice} onSignedIn={() => { setNotice(''); setPhase('loading'); }} />;
  }
  if (phase === 'loading' || !data) {
    return (
      <div className="center muted">
        {loadError ? (
          <>
            <div className="error">{loadError}</div>
            <button className="btn btn-inline" onClick={refresh}>Try again</button>
            <button className="link-btn" onClick={() => signOut()}>Sign out</button>
          </>
        ) : 'Loading…'}
      </div>
    );
  }
  return (
    <Dashboard
      data={data}
      setData={setData}
      refresh={refresh}
      loadError={loadError}
      lastLoaded={lastLoaded}
      onSignOut={() => signOut()}
    />
  );
}
