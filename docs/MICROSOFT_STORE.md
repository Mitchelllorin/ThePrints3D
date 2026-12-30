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

Pro is sold on Windows through Microsoft Store billing (src/services/msStoreBilling.ts),
built from Microsoft's Digital Goods API guide:
https://learn.microsoft.com/en-us/microsoft-edge/progressive-web-apps/how-to/digital-goods-api

Set up in Partner Center, once the app is created there:

1. The app's page → Add-ons → Create a new add-on.
2. Product type: **Durable**. Product ID: **theprints3d_pro_unlock** (exactly; the
   code looks for this ID). Lifetime: Forever.
3. Pricing: the same price as on Google Play. Fill in the Store listing (name
   "ThePrints3D Pro" and a description), then submit the add-on.

Until the add-on is live, the Windows app keeps Pro locked and offers no
purchase. Once it is live, the Upgrade sheet sells it through the Store's own
purchase window and Restore purchase reads it back from the Microsoft account.
A Play purchase does not carry over to Windows, and a Windows purchase does not
carry over to Android: they are separate stores.
