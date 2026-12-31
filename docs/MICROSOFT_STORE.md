# Microsoft Store (Windows)

ThePrints3D goes on the Microsoft Store as a web app: the Store installs a Windows
package that runs the live web build from https://app.theprints3d.com. Built from Microsoft's own docs:

- Publish a PWA to the Microsoft Store:
  https://learn.microsoft.com/en-us/microsoft-edge/progressive-web-apps/how-to/microsoft-store
- Microsoft Store Policies (10.1.1 web apps published by the domain owner,
  10.5 privacy policy, 10.8 in-app purchases, 11.11 IARC age rating):
  https://learn.microsoft.com/en-us/windows/apps/publish/store-policies

## What the repo provides

- Web app manifest with name, short_name, start_url, scope, id and icons up to 512px.
  PWABuilder makes every Windows tile size from the 512px icon.
- A service worker, registered in the browser and Windows builds only, never in
  the Android app.
- `.github/workflows/deploy-web-app.yml`: builds the app and deploys it to the
  Cloudflare Pages project `theprints3d-app` on every push to main, once the
  CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID secrets exist.

## Access code in a browser

The Store copy runs from the same address a browser can open, so the browser
asks for an access code (src/access, scripts/access-codes.mjs) and points
everyone else to the stores. The Store app skips it: Edge marks a launch from
the Microsoft Store with the referrer `app-info://platform/microsoft-store`
(same Microsoft guide, "Measure usage of your PWA installed from the Microsoft
Store"), and the app remembers that on the device.

## Updates

Code changes reach Windows users on their next launch with no resubmission.
A change to the manifest (name, icons) needs a new PWABuilder package and a new
submission in Partner Center.

## Purchases

The Windows build has no Google Play, so Play purchases do not carry over. On
Windows, a store-installed web app can sell through Microsoft Store billing with
the Digital Goods API (service `https://store.microsoft.com/billing`), with the
products created in Partner Center:
https://learn.microsoft.com/en-us/microsoft-edge/progressive-web-apps-chromium/how-to/digital-goods-api

ThePrints3D does this in `src/services/msStoreBilling.ts`, called from
`src/services/billing.ts` whenever the app is not the Android app. In Partner
Center, create one add-on on the ThePrints3D product:

- Type: **Durable**, product lifetime **Forever**.
- Product ID: `theprints3d_pro_unlock` (the same ID as on Google Play; the app asks the Store for exactly this).
- Price: the Pro price, set in Partner Center.

Until that add-on is live in the Store, the Windows app shows Pro as not for
sale yet, with no buy button and no link out to Google Play. A browser tab
never sees the Store, so it keeps the Google Play link as before.
