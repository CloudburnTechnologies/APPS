import type { LinkStatus, Platform } from './platforms.ts';

export interface Link {
  platformId: string;
  status: LinkStatus;
  prefer: 'app' | 'web';
}

export interface UserState {
  links: Record<string, Link>;
  custom: Platform[];
  inboxToken: string | null;
  /** GHL sync jobs that failed and will be retried */
  pendingSync: { kind: 'contact'; at: number; attempts: number }[];
}

export interface KV {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

export const emptyState = (): UserState => ({ links: {}, custom: [], inboxToken: null, pendingSync: [] });

export function loadState(kv: KV, userId: string): UserState {
  try {
    const raw = kv.getItem(`tb:state:${userId}`);
    if (!raw) return emptyState();
    const parsed = JSON.parse(raw) as Partial<UserState>;
    return { ...emptyState(), ...parsed };
  } catch {
    return emptyState();
  }
}

export function saveState(kv: KV, userId: string, s: UserState): void {
  try {
    kv.setItem(`tb:state:${userId}`, JSON.stringify(s));
  } catch {
    /* storage full or blocked: state stays in memory for this session */
  }
}

export function linkFor(s: UserState, platformId: string): Link {
  return s.links[platformId] ?? { platformId, status: 'not_set', prefer: 'web' };
}

export function setLink(s: UserState, platformId: string, patch: Partial<Link>): UserState {
  return { ...s, links: { ...s.links, [platformId]: { ...linkFor(s, platformId), ...patch } } };
}

/** Exponential backoff for GHL sync retries: 30s, 2m, 8m, 32m, then hourly. */
export function nextRetryDelayMs(attempts: number): number {
  return Math.min(30_000 * 4 ** attempts, 3_600_000);
}
