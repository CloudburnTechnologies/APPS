// TruckBroker.io sign-in. This login is for TruckBroker.io ONLY: it cannot sign anyone in to
// Direct Freight, Trulos or any other platform, which keep their own accounts.

export interface AppUser {
  id: string;
  email: string | null;
  name: string | null;
  demo: boolean;
  accessToken: string | null;
}

export interface PublicConfig {
  supabaseUrl?: string;
  /** The anon key is public by design; RLS protects the data. Never put the service role key here. */
  supabaseAnonKey?: string;
}

declare const __DEMO_ONLY__: boolean;

export interface AuthClient {
  configured: boolean;
  current(): Promise<AppUser | null>;
  signInWith(provider: 'google' | 'apple'): Promise<string | null>;
  magicLink(email: string): Promise<string | null>;
  signOut(): Promise<void>;
  onChange(cb: (u: AppUser | null) => void): void;
  /** Server-owned profile fields (inbox token is generated in the database). null in demo mode. */
  profile(): Promise<{ inboxToken: string | null; ghlContactId: string | null } | null>;
}

export const isEmail = (s: string) => /^[^@\s]{1,64}@[^@\s]+\.[a-z]{2,}$/i.test(s.trim()) && s.length <= 254;

export async function createAuth(cfg: PublicConfig): Promise<AuthClient> {
  if (!__DEMO_ONLY__ && cfg.supabaseUrl && cfg.supabaseAnonKey) {
    const { createClient } = await import('@supabase/supabase-js');
    const sb = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { flowType: 'pkce', persistSession: true, detectSessionInUrl: true } });
    const toUser = (s: { user: { id: string; email?: string; user_metadata?: Record<string, unknown> }; access_token: string } | null): AppUser | null =>
      s
        ? {
            id: s.user.id,
            email: s.user.email ?? null,
            name: (s.user.user_metadata?.full_name as string) ?? (s.user.user_metadata?.name as string) ?? null,
            demo: false,
            accessToken: s.access_token,
          }
        : null;
    return {
      configured: true,
      async current() {
        const { data } = await sb.auth.getSession();
        return toUser(data.session);
      },
      async signInWith(provider) {
        const { error } = await sb.auth.signInWithOAuth({ provider, options: { redirectTo: location.origin + location.pathname } });
        return error ? error.message : null;
      },
      async magicLink(email) {
        if (!isEmail(email)) return 'Enter a valid email address.';
        const { error } = await sb.auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: location.origin + location.pathname } });
        return error ? error.message : null;
      },
      async signOut() {
        await sb.auth.signOut();
      },
      onChange(cb) {
        sb.auth.onAuthStateChange((_e, s) => cb(toUser(s)));
      },
      async profile() {
        const { data, error } = await sb.from('profiles').select('inbox_token, ghl_contact_id').maybeSingle();
        if (error || !data) return null;
        return { inboxToken: data.inbox_token ?? null, ghlContactId: data.ghl_contact_id ?? null };
      },
    };
  }

  // Demo mode: preview builds with no Supabase project. Nothing leaves the device.
  let listener: ((u: AppUser | null) => void) | null = null;
  const KEY = 'tb:demo-user';
  const read = (): AppUser | null => {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? 'null');
    } catch {
      return null;
    }
  };
  return {
    configured: false,
    async current() {
      return read();
    },
    async signInWith() {
      const u: AppUser = { id: 'demo', email: null, name: 'Demo driver', demo: true, accessToken: null };
      try {
        localStorage.setItem(KEY, JSON.stringify(u));
      } catch {
        /* storage blocked: stay signed in for this visit */
      }
      listener?.(u);
      return null;
    },
    async magicLink(email) {
      return isEmail(email) ? 'Preview mode: email links are turned off. Use "Try the preview" instead.' : 'Enter a valid email address.';
    },
    async signOut() {
      try {
        localStorage.removeItem(KEY);
      } catch {
        /* ignore */
      }
      listener?.(null);
    },
    onChange(cb) {
      listener = cb;
    },
    async profile() {
      return null;
    },
  };
}

/** First sign-in: ask our server to create the GHL contact. Returns true when done or not needed. */
export async function syncGhlContact(u: AppUser, f: typeof fetch = fetch): Promise<{ ok: boolean; retry: boolean }> {
  if (u.demo || !u.accessToken) return { ok: true, retry: false };
  try {
    const r = await f('/api/ghl-contact', { method: 'POST', headers: { authorization: `Bearer ${u.accessToken}` } });
    if (r.ok) return { ok: true, retry: false };
    const body = (await r.json().catch(() => ({}))) as { retry?: boolean };
    return { ok: false, retry: body.retry !== false };
  } catch {
    return { ok: false, retry: true };
  }
}
