/**
 * The front door for the browser version.
 *
 * The app itself only loads once this says so. In the Android app, the
 * Microsoft Store app, the dev server, on localhost and on iPhones and iPads
 * it goes straight in. In any other browser it asks for an access code
 * (src/access/accessCore), and without one it shows a page pointing to the
 * store instead.
 */
import { Capacitor } from '@capacitor/core';
import accessList from './access/codes.json'
import { gateNeeded, storeLaunched, savedCodeStillActive, appleTouchDeviceHere } from './access/accessCore';
import { GATE_CONFIG } from './access/gateConfig';

function deviceStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

async function start(): Promise<void> {
  const storage = deviceStorage();
  const needed = gateNeeded({
    native: Capacitor.isNativePlatform(),
    dev: import.meta.env.DEV,
    buildFlag: import.meta.env.VITE_ACCESS_GATE,
    host: window.location.hostname,
    storeLaunch: storeLaunched(document.referrer, storage),
    // No App Store copy yet, so iPhones and iPads get the browser version.
    apple: appleTouchDeviceHere(),
  });
  if (!needed || (await savedCodeStillActive(accessList, storage))) {
    await import('./main.tsx');
    return;
  }
  const { showGatePage } = await import('./access/gatePage');
  showGatePage({ ...GATE_CONFIG, storage }, accessList, () => {
    import('./main.tsx');
  });
}

void start();
