// Launchpad platform registry. Tier 1 = API sync, Tier 2 = inbox sync, Tier 3 = one-tap launcher.
// RULE: never store third-party passwords, scrape, auto-login, or embed a platform's site.

export type Tier = 1 | 2 | 3;

export interface Launcher {
  label: string;
  url: string;
  /** false until the URL has been checked by a person against the live site */
  verified: boolean;
}

export interface Platform {
  id: string;
  name: string;
  website: string;
  tiers: Tier[];
  launchers: Launcher[];
  /** Local path under /logos/ once written permission is on file; null = neutral text tile */
  logo: string | null;
  /** Favicon used for user-added platforms until an official logo is added */
  favicon?: string;
  /** Sender address or domain to use in the Gmail filter, if known */
  alertSender?: string;
  official: boolean;
  /** Spec-time API status, shown to admins */
  apiStatus: string;
}

export const OFFICIAL_PLATFORMS: Platform[] = [
  {
    id: 'direct-freight',
    name: 'Direct Freight',
    website: 'https://www.directfreight.com/',
    tiers: [3, 2],
    launchers: [{ label: 'Open Direct Freight', url: 'https://www.directfreight.com/', verified: true }],
    logo: null,
    alertSender: 'directfreight.com',
    official: true,
    apiStatus: 'No public API found (2026-12-16). Partner/API request pending, see docs/partnerships.md.',
  },
  {
    id: 'trulos',
    name: 'Trulos',
    website: 'https://www.trulos.com/',
    tiers: [3, 2],
    launchers: [
      { label: 'Trulos Load Board', url: 'https://www.trulos.com/', verified: true },
      { label: 'Trulos Dispatch', url: 'https://dispatch.trulos.com/', verified: true },
      // Bonus tile: opens their page. Do not copy or embed their parking data.
      { label: 'Truck Parking Map', url: 'https://www.trulos.com/', verified: false },
    ],
    logo: null,
    alertSender: 'trulos.com',
    official: true,
    apiStatus: 'No public API found (2026-12-16). Partner/API request pending, see docs/partnerships.md.',
  },
];

/** Normalize a user-typed website into a safe https URL, or null if it is not a plausible public site. */
export function normalizeUrl(input: string): string | null {
  const raw = input.trim();
  if (!raw || raw.length > 300) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  if (!host.includes('.') || host.endsWith('.') || /^[\d.]+$/.test(host) || host === 'localhost') return null;
  url.protocol = 'https:';
  url.hash = '';
  return url.toString();
}

export function slugify(name: string): string {
  return name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
}

export function cleanName(name: string): string | null {
  // eslint-disable-next-line no-control-regex
  const n = name.replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim();
  return n.length >= 2 && n.length <= 40 ? n : null;
}

export type AddResult = { ok: true; platform: Platform } | { ok: false; error: string };

/** "Add Any Platform": build a Tier 3 launcher + Tier 2 inbox tile from a name and website. */
export function buildCustomPlatform(name: string, website: string, existing: Platform[]): AddResult {
  const cleaned = cleanName(name);
  if (!cleaned) return { ok: false, error: 'Enter a name between 2 and 40 characters.' };
  const url = normalizeUrl(website);
  if (!url) return { ok: false, error: 'Enter a website like example.com.' };
  const host = new URL(url).hostname.replace(/^www\./, '');
  const match = existing.find((p) => new URL(p.website).hostname.replace(/^www\./, '') === host);
  if (match) return { ok: false, error: `${match.name} is already on your Launchpad.` };
  let id = `custom-${slugify(cleaned) || 'platform'}`;
  if (existing.some((p) => p.id === id)) id = `${id}-${existing.length + 1}`;
  return {
    ok: true,
    platform: {
      id,
      name: cleaned,
      website: url,
      tiers: [3, 2],
      launchers: [{ label: `Open ${cleaned}`, url, verified: false }],
      logo: null,
      favicon: `${new URL(url).origin}/favicon.ico`,
      alertSender: host,
      official: false,
      apiStatus: 'User-added platform.',
    },
  };
}

/** Admin action: promote a user-added platform to an official tile. */
export function promoteToOfficial(p: Platform): Platform {
  return { ...p, id: p.id.replace(/^custom-/, ''), official: true, apiStatus: 'Promoted by admin. Verify launcher URLs and request API access.' };
}

export type LinkStatus = 'not_set' | 'forwarding' | 'receiving';
export type Health = 'grey' | 'amber' | 'green';

export function healthOf(status: LinkStatus): Health {
  return status === 'receiving' ? 'green' : status === 'forwarding' ? 'amber' : 'grey';
}

export function healthLabel(status: LinkStatus): string {
  return status === 'receiving' ? 'Loads arriving' : status === 'forwarding' ? 'Waiting for first load' : 'Not linked yet';
}

export function tierLabel(tiers: Tier[]): string {
  if (tiers.includes(1)) return 'Full sync';
  if (tiers.includes(2)) return 'Inbox sync';
  return 'Launcher';
}

export function monogram(name: string): string {
  const words = name.split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : name.slice(0, 2)).toUpperCase();
}
