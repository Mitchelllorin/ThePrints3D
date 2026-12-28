/**
 * Access codes for the browser version of the app.
 *
 * The Play app and the Microsoft Store app are what people buy. The browser
 * copy stays up for testers and pilot schools, and it opens only with an
 * access code. Everyone else gets a page that points to the stores.
 *
 * HOW STRONG THIS IS: the check runs in the browser. It stops anyone who
 * opens the link, which is what it is for. Someone who knows how to edit a
 * web page in their browser's developer tools can get past it, because the
 * app's files are still public. A check on the server would close that, and
 * is the next step if it ever matters. The codes themselves are never in the
 * app: only a one-way fingerprint (SHA-256) of each, so reading the app's
 * code does not give anyone a working code.
 *
 * ONE LIST FOR THE FAMILY: src/access/codes.json is the same file in every
 * app, so one code opens all of them. Issue and revoke codes with
 * `node scripts/access-codes.mjs` (see that file), then copy codes.json to
 * the other apps. A revoked code stops working the next time the page loads,
 * for people already in as well.
 *
 * Who never sees the gate: the Android app, the Microsoft Store app, the
 * dev server, a build made with VITE_ACCESS_GATE=0, anything served from
 * this computer (localhost), so promo and test scripts keep running, and
 * iPhones and iPads, which have no store copy yet (Mitchell, Dec 27 2026).
 */

/** Where an accepted code is kept on this device. */
export const ACCESS_STORAGE_KEY = '3dlf.webAccess';

/** Set once the app has been opened from the Microsoft Store. */
export const STORE_LAUNCH_KEY = '3dlf.msStoreLaunch';

/**
 * Microsoft Edge sends this as the referrer on the first navigation when a web
 * app installed from the Microsoft Store starts. Microsoft's guide, "Publish a
 * PWA to the Microsoft Store", section "Measure usage of your PWA installed
 * from the Microsoft Store".
 */
export const MS_STORE_REFERRER = 'app-info://platform/microsoft-store';

export type AccessList = { salt: string; codes: { id: string; hash: string }[] }

export type GateContext = {
  native?: boolean
  dev?: boolean
  buildFlag?: string
  host?: string
  storeLaunch?: boolean
  apple?: boolean
}

export type DeviceInfo = {
  userAgent?: string
  platform?: string
  maxTouchPoints?: number
}

/**
 * Is this an iPhone, iPod or iPad? Every browser on them runs on Safari's
 * engine, so Chrome or Firefox on an iPhone counts too. An iPad on iPadOS 13
 * or later says it is a Mac, so a "Mac" with a touch screen is an iPad: real
 * Macs have no touch screen.
 */
export function isAppleTouchDevice({ userAgent = '', platform = '', maxTouchPoints = 0 }: DeviceInfo = {}): boolean {
  if (/\b(iPhone|iPad|iPod)\b/.test(userAgent)) return true;
  const saysMac = /Macintosh|Mac OS X/.test(userAgent) || platform === 'MacIntel';
  return saysMac && maxTouchPoints > 1;
}

/** The same question about the device this page is running on. */
export function appleTouchDeviceHere(): boolean {
  try {
    const nav = globalThis.navigator;
    if (!nav) return false;
    return isAppleTouchDevice({ userAgent: nav.userAgent, platform: nav.platform, maxTouchPoints: nav.maxTouchPoints });
  } catch {
    return false;
  }
}

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1', '[::1]', 'rainmaker'];

/** Upper case, letters and digits only: "abcd-efgh 23" reads as ABCDEFGH23. */
export function normalizeCode(raw: unknown): string {
  return String(raw ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

/** SHA-256 of salt + code, as hex. Same sum the issuing script makes. */
export async function hashCode(raw: unknown, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${normalizeCode(raw)}`);
  const sum = await globalThis.crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(sum), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Is this code on the list? Anything under 8 characters is never a code. */
export async function codeIsActive(raw: unknown, list: AccessList | null | undefined): Promise<boolean> {
  const code = normalizeCode(raw);
  if (code.length < 8 || !list || !Array.isArray(list.codes)) return false;
  if (!globalThis.crypto?.subtle) return false;
  const hash = await hashCode(code, list.salt);
  return list.codes.some((c) => !!c && c.hash === hash);
}

/** This computer, or MY brother's laptop on the home network. */
export function isLocalHost(host: unknown): boolean {
  const h = String(host ?? '').toLowerCase();
  return LOCAL_HOSTS.includes(h) || h.endsWith('.localhost');
}

/**
 * Does this copy of the app need a code? A plain function of where it runs,
 * so it can be tested.
 */
export function gateNeeded({ native = false, dev = false, buildFlag, host = '', storeLaunch = false, apple = false }: GateContext = {}): boolean {
  if (native) return false;
  if (apple) return false;
  if (dev) return false;
  if (buildFlag === '0') return false;
  if (isLocalHost(host)) return false;
  if (storeLaunch) return false;
  return true;
}

function safeGet(storage: Storage | null | undefined, key: string): string | null {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function safeSet(storage: Storage | null | undefined, key: string, value: string | null): void {
  try {
    if (value == null) storage?.removeItem(key);
    else storage?.setItem(key, value);
  } catch {
    /* private browsing: the code is asked for again next time */
  }
}

/** Was this copy started from the Microsoft Store, now or before? */
export function storeLaunched(referrer: string, storage: Storage | null | undefined): boolean {
  if (referrer === MS_STORE_REFERRER) {
    safeSet(storage, STORE_LAUNCH_KEY, '1');
    return true;
  }
  return safeGet(storage, STORE_LAUNCH_KEY) === '1';
}

/**
 * Checks the code kept on this device against the current list. A code that
 * has been revoked is forgotten, so the gate shows again.
 */
export async function savedCodeStillActive(list: AccessList, storage: Storage | null | undefined): Promise<boolean> {
  const saved = safeGet(storage, ACCESS_STORAGE_KEY);
  if (!saved) return false;
  if (await codeIsActive(saved, list)) return true;
  safeSet(storage, ACCESS_STORAGE_KEY, null);
  return false;
}

/** Keeps an accepted code so the gate does not ask again on this device. */
export function rememberCode(raw: unknown, storage: Storage | null | undefined): void {
  safeSet(storage, ACCESS_STORAGE_KEY, normalizeCode(raw));
}
