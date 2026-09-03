import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';

const CARDS = [
  { icon: '🏥', title: 'Your listing', desc: 'Manage your practice profile, specialties, hours, insurances, and more.', tag: 'Manage', live: true, to: '/listing' },
  { icon: '📨', title: 'Connection requests', desc: 'Warm intake leads from families — accept or decline, with their details ready for your team.', tag: 'Open', live: true, to: '/requests' },
  { icon: '💳', title: 'Membership & billing', desc: 'See your plan options and 3-month free beta.', tag: 'View', live: true, to: '/billing' },
  { icon: '📄', title: 'Shared provider reports', desc: 'Clean summaries families choose to share, straight to you.', tag: 'Coming soon', live: false },
  { icon: '📅', title: 'Appointment prep visibility', desc: 'See the questions and concerns a family is bringing before they walk in.', tag: 'Coming soon', live: false },
  { icon: '📈', title: 'Progress tracking', desc: 'Follow a family’s goals and milestones across visits when they choose to share.', tag: 'Coming soon', live: false },
];

export default function Dashboard() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const name = user?.givenName || (user?.email ? user.email.split('@')[0] : 'there');

  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-brand">
          <span className="dot">🧩</span>
          <span>Provider Portal</span>
        </div>
        <div className="topbar-user">
          <span>{user?.email}</span>
          <button className="link-btn" onClick={() => navigate('/change-password')}>Change password</button>
          <button className="link-btn" onClick={logout}>Sign out</button>
        </div>
      </header>

      <div className="container">
        <div className="welcome">
          <h2>Welcome, {name} 👋</h2>
          <p>This is your home base for connecting with families across the Guided Pathways community.</p>
        </div>

        <div className="grid">
          {CARDS.map((c) => (
            <div
              className="card"
              key={c.title}
              onClick={c.to ? () => navigate(c.to!) : undefined}
              style={c.to ? { cursor: 'pointer' } : undefined}
            >
              <span className={c.live ? 'tag live' : 'tag'}>{c.tag}</span>
              <span className="icon">{c.icon}</span>
              <h3>{c.title}</h3>
              <p>{c.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
