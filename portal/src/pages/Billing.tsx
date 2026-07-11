import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';

const TIERS = [
  {
    id: 'gaps', name: 'Fill My Gaps', price: 50, limit: 'Up to 10 connections / month',
    features: ['Directory listing', 'Rich practice profile', 'Up to 10 warm leads a month', 'Accept / decline control'],
    popular: false,
  },
  {
    id: 'grow', name: 'Grow My Practice', price: 75, limit: 'Up to 100 connections / month',
    features: ['Everything in Fill My Gaps', 'Up to 100 warm leads a month', 'Priority placement in results', 'Added to Diagnosis Assistance'],
    popular: true,
  },
  {
    id: 'schedule', name: 'Fill My Schedule', price: 100, limit: 'Unlimited connections',
    features: ['Everything in Grow My Practice', 'Unlimited warm leads', 'Featured provider badge', 'Early access to new tools'],
    popular: false,
  },
];

export default function Billing() {
  const { user } = useAuth();
  const navigate = useNavigate();

  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-brand"><span className="dot">🧩</span><span>Provider Portal</span></div>
        <div className="topbar-user"><span>{user?.email}</span></div>
      </header>

      <div className="container">
        <div className="page-head">
          <h2>Membership & billing</h2>
          <button className="back-link" onClick={() => navigate('/')}>← Dashboard</button>
        </div>
        <p className="page-sub">Being listed is always free. You only pay to connect with families.</p>

        <div className="beta-banner">
          <b>🎉 You’re a founding beta provider — your first 3 months are free.</b>
          <p>Explore everything, get real leads, and we’ll remind you before your beta ends. No charge until then.</p>
        </div>

        <div className="tiers">
          {TIERS.map((t) => (
            <div key={t.id} className={`tier${t.popular ? ' popular' : ''}`}>
              {t.popular && <span className="flag">MOST POPULAR</span>}
              <h3>{t.name}</h3>
              <div className="price">${t.price}<span> / mo</span></div>
              <div className="limit">{t.limit}</div>
              <ul>
                {t.features.map((f) => <li key={f}>{f}</li>)}
              </ul>
              <button className="choose" disabled title="Available after your free beta">
                Free during beta
              </button>
            </div>
          ))}
        </div>

        <p className="billing-note">
          Prices are our launch rates and may change. Billed monthly, cancel anytime. Questions? Email contact@autismpathways.app
        </p>
      </div>
    </div>
  );
}
