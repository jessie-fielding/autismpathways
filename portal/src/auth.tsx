import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { apiLogin, apiSignup, getMe, setToken, setRefreshToken, clearSession, getToken, type Me } from './api';
import { track, identifyProvider } from './analytics';

interface AuthContextValue {
  user: Me | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  signup: (email: string, password: string, firstName: string, lastName: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue>(null as unknown as AuthContextValue);

export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!getToken()) {
      setLoading(false);
      return;
    }
    getMe()
      .then((me) => { setUser(me); identifyProvider(me.email); })
      .catch(() => clearSession())
      .finally(() => setLoading(false));
  }, []);

  const login = async (email: string, password: string) => {
    const { token, refreshToken } = await apiLogin(email, password);
    setToken(token);
    if (refreshToken) setRefreshToken(refreshToken);
    const me = await getMe();
    setUser(me);
    identifyProvider(me.email);
    track('provider_login');
  };

  const signup = async (email: string, password: string, firstName: string, lastName: string) => {
    const { token, refreshToken } = await apiSignup(email, password, firstName, lastName);
    setToken(token);
    if (refreshToken) setRefreshToken(refreshToken);
    const me = await getMe();
    setUser(me);
    identifyProvider(me.email);
    track('provider_signup');
  };

  const logout = () => {
    clearSession();
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, signup, logout }}>
      {children}
    </AuthContext.Provider>
  );
}
