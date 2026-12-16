import { createAuth, isEmail, syncGhlContact, type AppUser, type AuthClient, type PublicConfig } from './auth.ts';
import { clear, h } from './dom.ts';
import { guideFor } from './guides.ts';
import { inboxAddress, isValidToken, newInboxToken } from './inbox.ts';
import { OFFICIAL_PLATFORMS, buildCustomPlatform, healthLabel, healthOf, monogram, tierLabel, type Platform } from './platforms.ts';
import { linkFor, loadState, nextRetryDelayMs, saveState, setLink, type UserState } from './store.ts';

declare global {
  interface Window {
    TB_CONFIG?: PublicConfig;
  }
}

const app = document.getElementById('app')!;
const sheet = document.getElementById('sheet') as HTMLDialogElement;
const toastEl = document.getElementById('toast')!;
let auth: AuthClient;
let user: AppUser | null = null;
let state: UserState;

function toast(msg: string) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  setTimeout(() => toastEl.classList.remove('show'), 3200);
}

const memoryKV = new Map<string, string>();
const kv = (() => {
  try {
    localStorage.setItem('tb:probe', '1');
    localStorage.removeItem('tb:probe');
    return localStorage;
  } catch {
    return { getItem: (k: string) => memoryKV.get(k) ?? null, setItem: (k: string, v: string) => void memoryKV.set(k, v), removeItem: (k: string) => void memoryKV.delete(k) };
  }
})();

function persist() {
  if (user) saveState(kv, user.id, state);
}

function allPlatforms(): Platform[] {
  return [...OFFICIAL_PLATFORMS, ...state.custom];
}

function inbox(): string {
  if (!state.inboxToken || !isValidToken(state.inboxToken)) {
    state.inboxToken = newInboxToken();
    persist();
  }
  return inboxAddress(state.inboxToken);
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Copied');
  } catch {
    toast('Copy failed. Press and hold the address to copy it.');
  }
}

// ---------- Sign-in ----------
function renderSignIn(msg = '') {
  clear(app);
  const status = h('p', { class: 'form-msg', role: 'status', 'aria-live': 'polite' }, msg);
  const email = h('input', { type: 'email', id: 'email', autocomplete: 'email', inputmode: 'email', placeholder: 'you@company.com', required: true }) as HTMLInputElement;
  const go = async (provider: 'google' | 'apple') => {
    status.textContent = 'Opening sign-in…';
    const err = await auth.signInWith(provider);
    if (err) status.textContent = `Sign-in did not start: ${err}`;
  };
  app.append(
    h(
      'main',
      { class: 'signin' },
      h(
        'section',
        { class: 'hero' },
        h(
          'div',
          { class: 'sign sign-hero' },
          h('span', { class: 'exit-tab' }, 'EXIT 1'),
          h('p', { class: 'sign-kicker' }, 'TruckBroker', h('span', {}, '.io')),
          h('h1', {}, 'Every load board', h('br'), 'one tap away'),
          h('p', { class: 'sign-sub' }, arrowIcon(), h('span', {}, 'Direct Freight'), h('span', {}, 'Trulos'), h('span', {}, 'Your boards')),
        ),
        roadArt(),
      ),
      h(
        'section',
        { class: 'gate' },
        h('p', { class: 'lede' }, 'Open your boards from one Launchpad and forward their load alerts into one feed.'),
        h(
          'div',
          { class: 'stack' },
          h('button', { class: 'btn btn-provider', type: 'button', onclick: () => go('google') }, googleIcon(), 'Continue with Google'),
          h('button', { class: 'btn btn-provider btn-apple', type: 'button', onclick: () => go('apple') }, appleIcon(), 'Continue with Apple'),
        ),
        h(
          'form',
          {
            class: 'magic',
            novalidate: true,
            onsubmit: async (e: Event) => {
              e.preventDefault();
              if (!isEmail(email.value)) {
                status.textContent = 'Enter a valid email address.';
                email.focus();
                return;
              }
              status.textContent = 'Sending…';
              const err = await auth.magicLink(email.value);
              status.textContent = err ?? 'Check your email for a sign-in link.';
            },
          },
          h('label', { for: 'email' }, 'Or get a sign-in link by email'),
          h('div', { class: 'row' }, email, h('button', { class: 'btn btn-ghost', type: 'submit' }, 'Send link')),
        ),
        status,
        !auth.configured && h('button', { class: 'btn btn-go', type: 'button', onclick: () => go('google') }, 'Try the preview', arrowIcon()),
        h('p', { class: 'fineprint' }, 'This signs you in to TruckBroker.io only. Your Direct Freight, Trulos and other accounts stay separate, and we never ask for their passwords.'),
      ),
    ),
    footer(),
  );
}

// ---------- Launchpad ----------
function tile(p: Platform, exitNo: number): HTMLElement {
  const link = linkFor(state, p.id);
  const health = healthOf(link.status);
  const icon = p.logo
    ? h('img', { src: p.logo, alt: '', width: '40', height: '40' })
    : p.favicon
      ? faviconIcon(p)
      : h('span', { class: 'mono', 'aria-hidden': 'true' }, monogram(p.name));
  const [primary, ...more] = p.launchers;
  return h(
    'li',
    { class: 'tile-wrap', style: `--i:${exitNo}` },
    h(
      'article',
      { class: 'sign tile' },
      h('span', { class: 'exit-tab' }, `EXIT ${exitNo}`),
      h(
        'div',
        { class: 'tile-head' },
        h('div', { class: 'tile-icon' }, icon),
        h('div', { class: 'tile-title' }, h('h2', {}, p.name), h('span', { class: 'plate' }, tierLabel(p.tiers))),
      ),
      h('p', { class: `status status-${health}` }, h('span', { class: 'dot', 'aria-hidden': 'true' }), healthLabel(link.status)),
      primary &&
        h(
          'a',
          { class: 'btn btn-sign', href: primary.url, target: '_blank', rel: 'noopener noreferrer', onclick: () => offlineHint(p) },
          primary.label,
          arrowIcon(),
        ),
      more.length > 0 &&
        h(
          'div',
          { class: 'more-links' },
          ...more.map((l) => h('a', { class: 'btn btn-outline', href: l.url, target: '_blank', rel: 'noopener noreferrer', onclick: () => offlineHint(p) }, l.label)),
        ),
      h('button', { class: 'btn btn-link', type: 'button', onclick: () => openGuide(p) }, link.status === 'not_set' ? 'How to link →' : 'Link settings →'),
    ),
  );
}

function offlineHint(p: Platform) {
  if (!navigator.onLine) toast(`You're offline. ${p.name} will load when you have signal.`);
}

function renderLaunchpad() {
  clear(app);
  const platforms = allPlatforms();
  const linked = platforms.filter((p) => linkFor(state, p.id).status !== 'not_set').length;
  app.append(
    h(
      'header',
      { class: 'top' },
      h('div', { class: 'brand' }, h('span', { class: 'brand-mark', 'aria-hidden': 'true' }, 'TB'), h('span', {}, 'TruckBroker', h('em', {}, '.io'))),
      h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => auth.signOut() }, 'Sign out'),
    ),
    h(
      'main',
      { class: 'pad' },
      h(
        'section',
        { class: 'pad-hero' },
        h('div', {}, h('p', { class: 'eyebrow' }, user?.name ? `Hi ${user.name.split(' ')[0]}` : 'Welcome back'), h('h1', {}, 'Your Launchpad')),
        h('div', { class: 'milepost', role: 'img', 'aria-label': `${linked} of ${platforms.length} platforms linked` }, h('span', {}, 'LINKED'), h('strong', {}, `${linked}/${platforms.length}`)),
      ),
      user?.demo && h('p', { class: 'banner' }, 'Preview mode: links and settings are saved on this device only.'),
      !navigator.onLine && h('p', { class: 'banner banner-warn', role: 'status' }, "You're offline. Tiles still open; alerts sync when you're back."),
      state.pendingSync.length > 0 && h('p', { class: 'banner', role: 'status' }, 'Your account is saved. We are still syncing it to our CRM and will retry automatically.'),
      h(
        'ul',
        { class: 'grid' },
        ...platforms.map((p, i) => tile(p, i + 1)),
        h(
          'li',
          { class: 'tile-wrap', style: `--i:${platforms.length + 1}` },
          h('button', { class: 'add-btn', type: 'button', onclick: openAdd }, h('span', { class: 'diamond', 'aria-hidden': 'true' }, h('span', {}, '+')), h('strong', {}, 'Add a platform'), h('small', {}, 'Any load board, TMS or factoring site')),
        ),
      ),
    ),
    footer(),
  );
}

// ---------- Bottom sheets ----------
function openSheet(title: string, ...body: (Node | false | null)[]) {
  clear(sheet);
  sheet.append(
    h(
      'div',
      { class: 'sheet-inner' },
      h('div', { class: 'sheet-head' }, h('h2', { id: 'sheet-title' }, title), h('button', { class: 'btn btn-close', type: 'button', 'aria-label': 'Close', onclick: () => sheet.close() }, '✕')),
      ...body.filter((b): b is Node => !!b),
    ),
  );
  sheet.setAttribute('aria-labelledby', 'sheet-title');
  sheet.showModal();
}

function openGuide(p: Platform) {
  const address = inbox();
  const g = guideFor(p, address);
  const link = linkFor(state, p.id);
  openSheet(
    g.heading,
    h(
      'ol',
      { class: 'steps' },
      ...g.steps.map((s, i) =>
        h(
          'li',
          {},
          shield(i + 1),
          h(
            'div',
            {},
            h('strong', {}, s.title),
            !s.verified && h('span', { class: 'tag-unverified', title: 'Not yet checked against the current site' }, 'Check on their site'),
            h('p', {}, s.body),
            s.copy && h('div', { class: 'copy-row' }, h('code', {}, s.copy), h('button', { class: 'btn btn-go btn-sm', type: 'button', onclick: () => copy(s.copy!) }, 'Copy')),
          ),
        ),
      ),
    ),
    h('details', { class: 'more' }, h('summary', {}, 'Gmail filter, step by step'), h('ol', {}, ...g.gmailFilter.map((t) => h('li', {}, t)))),
    h('details', { class: 'more' }, h('summary', {}, 'Troubleshooting'), h('dl', {}, ...g.troubleshooting.flatMap((t) => [h('dt', {}, t.problem), h('dd', {}, t.fix)]))),
    h(
      'div',
      { class: 'sheet-actions' },
      link.status === 'not_set'
        ? h('button', { class: 'btn btn-go', type: 'button', onclick: () => updateLink(p, 'forwarding', 'Nice. The light turns green when the first load arrives.') }, 'I set up forwarding')
        : h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => updateLink(p, 'not_set', 'Link reset. Repeat steps 3 and 4 to reconnect.') }, 'Reset link'),
      !p.official && h('button', { class: 'btn btn-ghost danger', type: 'button', onclick: () => removeCustom(p) }, 'Remove tile'),
    ),
  );
}

function updateLink(p: Platform, status: 'not_set' | 'forwarding', msg: string) {
  state = setLink(state, p.id, { status });
  persist();
  sheet.close();
  renderLaunchpad();
  toast(msg);
}

function removeCustom(p: Platform) {
  state = { ...state, custom: state.custom.filter((c) => c.id !== p.id) };
  delete state.links[p.id];
  persist();
  sheet.close();
  renderLaunchpad();
  toast(`${p.name} removed`);
}

function openAdd() {
  const msg = h('p', { class: 'form-msg', role: 'status', 'aria-live': 'polite' });
  const name = h('input', { id: 'pname', autocomplete: 'off', maxlength: '40', placeholder: 'e.g. My Load Board', required: true }) as HTMLInputElement;
  const site = h('input', { id: 'psite', type: 'url', inputmode: 'url', autocomplete: 'url', placeholder: 'example.com', required: true }) as HTMLInputElement;
  openSheet(
    'Add a platform',
    h('p', { class: 'muted' }, "Any load board, TMS or factoring site works. We'll make a one-tap tile and give you the steps to forward its alerts here."),
    h(
      'form',
      {
        class: 'add-form',
        novalidate: true,
        onsubmit: (e: Event) => {
          e.preventDefault();
          const r = buildCustomPlatform(name.value, site.value, allPlatforms());
          if (!r.ok) {
            msg.textContent = r.error;
            return;
          }
          state = { ...state, custom: [...state.custom, r.platform] };
          persist();
          sheet.close();
          renderLaunchpad();
          toast(`${r.platform.name} added`);
        },
      },
      h('label', { for: 'pname' }, 'Platform name'),
      name,
      h('label', { for: 'psite' }, 'Website'),
      site,
      msg,
      h('button', { class: 'btn btn-go', type: 'submit' }, 'Add tile'),
    ),
  );
  name.focus();
}

function footer(): HTMLElement {
  return h(
    'footer',
    { class: 'foot' },
    h('p', {}, 'Logos and names are trademarks of their owners. TruckBroker.io is not affiliated with or endorsed by the platforms shown. We never store your passwords for other sites.'),
  );
}

function faviconIcon(p: Platform): HTMLElement {
  const fallback = h('span', { class: 'mono', 'aria-hidden': 'true' }, monogram(p.name));
  const img = h('img', { src: p.favicon!, alt: '', width: '32', height: '32', referrerpolicy: 'no-referrer', loading: 'lazy' }) as HTMLImageElement;
  img.addEventListener('error', () => img.replaceWith(fallback));
  return img;
}

function svg(path: string, fill = 'currentColor'): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('width', '20');
  s.setAttribute('height', '20');
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', path);
  p.setAttribute('fill', fill);
  s.append(p);
  return s;
}
const arrowIcon = () => svg('M5 12h11.6l-4.3-4.3 1.4-1.4L20.4 13l-6.7 6.7-1.4-1.4 4.3-4.3H5z');

function shield(n: number): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 40 42');
  s.setAttribute('class', 'shield');
  s.setAttribute('aria-hidden', 'true');
  const top = document.createElementNS(ns, 'path');
  top.setAttribute('d', 'M3 4c6 2 11 2 17-1 6 3 11 3 17 1l1 9H2z');
  top.setAttribute('class', 'shield-top');
  const body = document.createElementNS(ns, 'path');
  body.setAttribute('d', 'M2 15h36c0 13-7 21-18 26C9 36 2 28 2 15z');
  body.setAttribute('class', 'shield-body');
  const t = document.createElementNS(ns, 'text');
  t.setAttribute('x', '20');
  t.setAttribute('y', '33');
  t.setAttribute('text-anchor', 'middle');
  t.textContent = String(n);
  s.append(top, body, t);
  return s;
}

function roadArt(): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 400 120');
  s.setAttribute('preserveAspectRatio', 'none');
  s.setAttribute('class', 'road');
  s.setAttribute('aria-hidden', 'true');
  const mk = (tag: string, attrs: Record<string, string>) => {
    const el = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    s.append(el);
  };
  mk('path', { d: 'M170 0h60l170 120H0z', class: 'road-surface' });
  mk('path', { d: 'M172 0L8 120M228 0l164 120', class: 'road-edge' });
  mk('path', { d: 'M200 0v120', class: 'road-dash' });
  return s;
}

const googleIcon = () =>
  svg('M21.35 11.1H12v2.98h5.35c-.23 1.4-1.66 4.1-5.35 4.1a5.9 5.9 0 1 1 0-11.8c1.84 0 3.07.78 3.78 1.45l2.57-2.48A9.6 9.6 0 0 0 12 2.4a9.6 9.6 0 1 0 0 19.2c5.54 0 9.21-3.9 9.21-9.38 0-.63-.07-1.1-.16-1.6z');
const appleIcon = () =>
  svg('M16.37 12.6c-.02-2.2 1.8-3.26 1.88-3.31a4.05 4.05 0 0 0-3.18-1.72c-1.35-.14-2.64.8-3.33.8-.69 0-1.75-.78-2.88-.76a4.26 4.26 0 0 0-3.6 2.19c-1.54 2.67-.39 6.62 1.1 8.79.73 1.06 1.6 2.25 2.74 2.2 1.1-.04 1.51-.71 2.84-.71 1.32 0 1.7.71 2.86.69 1.18-.02 1.93-1.08 2.65-2.14a9.4 9.4 0 0 0 1.2-2.47 3.83 3.83 0 0 1-2.28-3.56zM14.2 6.13a3.82 3.82 0 0 0 .88-2.75 3.9 3.9 0 0 0-2.53 1.31 3.64 3.64 0 0 0-.9 2.65 3.22 3.22 0 0 0 2.55-1.21z');

// ---------- GHL sync with retry ----------
async function runSync() {
  if (!user || user.demo) return;
  const profile = await auth.profile();
  if (profile?.inboxToken && isValidToken(profile.inboxToken)) state.inboxToken = profile.inboxToken;
  if (profile?.ghlContactId) {
    state.pendingSync = [];
    persist();
    return;
  }
  const r = await syncGhlContact(user);
  if (r.ok) state.pendingSync = [];
  else if (r.retry) {
    const job = state.pendingSync[0] ?? { kind: 'contact' as const, at: Date.now(), attempts: 0 };
    job.attempts += 1;
    state.pendingSync = [job];
    setTimeout(runSync, nextRetryDelayMs(job.attempts));
  }
  persist();
  renderLaunchpad();
}

async function onUser(u: AppUser | null) {
  user = u;
  if (!u) {
    renderSignIn();
    return;
  }
  state = loadState(kv, u.id);
  renderLaunchpad();
  void runSync();
}

async function start() {
  auth = await createAuth(window.TB_CONFIG ?? {});
  auth.onChange((u) => void onUser(u));
  window.addEventListener('online', () => user && renderLaunchpad());
  window.addEventListener('offline', () => user && renderLaunchpad());
  sheet.addEventListener('click', (e) => {
    if (e.target === sheet) sheet.close();
  });
  await onUser(await auth.current());
}

start().catch(() => {
  clear(app);
  app.append(h('main', { class: 'signin' }, h('h1', {}, 'Something went wrong'), h('p', {}, 'Reload the page. If it keeps happening, check your connection.')));
});
