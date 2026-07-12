// Portal analytics — same Mixpanel project as the mobile app, so provider
// activity across app + web shows up together. Founder accounts opt out.
import mixpanel from 'mixpanel-browser';

const TOKEN = 'b2d115fd886e590ff58399184e38f918';
const DEV_EMAILS = ['jessienrabe@gmail.com'];

let inited = false;
function mp() {
  if (!inited) {
    try {
      mixpanel.init(TOKEN, { track_pageview: false, persistence: 'localStorage' });
      inited = true;
    } catch {
      /* offline / blocked — ignore */
    }
  }
  return mixpanel;
}

export function track(event: string, props?: Record<string, unknown>) {
  try {
    mp().track(event, { ...(props || {}), platform: 'web_portal' });
  } catch {
    /* ignore */
  }
}

// Identify a provider on login/signup so their web + app activity links up.
// Tags them is_provider (segmentable) and opts founder accounts out entirely.
export function identifyProvider(email?: string) {
  try {
    const m = mp();
    if (email && DEV_EMAILS.includes(email.toLowerCase().trim())) {
      m.opt_out_tracking();
      return;
    }
    m.opt_in_tracking();
    if (email) {
      m.identify(email);
      m.people.set({ $email: email, is_provider: true });
    }
  } catch {
    /* ignore */
  }
}
