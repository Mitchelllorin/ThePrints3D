/**
 * WHICH BUILD THIS IS (Mitchell, 9 Dec 2026: "post a version number in app so
 * I know which build I'm using"). Every Play build used to call itself 1.0.0,
 * so there was no telling whether an update had landed.
 *
 * The release build (build-aab.yml) sets these from its run number — the same
 * number Android's versionCode and versionName are made from — so what the app
 * says matches the Play Store's "About this app": build 59 reads 1.0.59. Any
 * build without a number (the web version, a local build) says web, the same
 * as CircuiTry3D and AutoMotive3D (Mitchell, 23 Dec 2026: the three apps are
 * "always one and the same").
 */
const env = import.meta.env as Record<string, string | undefined>

export const APP_VERSION = env.VITE_APP_VERSION?.trim() || 'web'
export const APP_BUILD = env.VITE_APP_BUILD?.trim() || ''
export const APP_COMMIT = (env.VITE_APP_COMMIT?.trim() || '').slice(0, 7)

/** "Version 1.0.59"; a typed release name also gives its build: "Version 2.1 (build 59)". */
export function versionLabel(version = APP_VERSION, build = APP_BUILD): string {
  if (!build || version === 'web' || version.endsWith(`.${build}`)) return `Version ${version}`
  return `Version ${version} (build ${build})`
}
