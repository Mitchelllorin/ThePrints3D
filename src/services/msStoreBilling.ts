/**
 * MICROSOFT STORE BILLING — the same one-time Pro unlock, on Windows.
 *
 * The Windows app is the web build installed from the Microsoft Store
 * (docs/MICROSOFT_STORE.md). There is no Google Play there, so Pro is sold as
 * a Durable add-on in Partner Center and bought through the Digital Goods API
 * and the Payment Request API, as Microsoft documents them:
 *   https://learn.microsoft.com/en-us/microsoft-edge/progressive-web-apps/how-to/digital-goods-api
 *   https://github.com/MicrosoftEdge/MSEdgeExplainers/blob/main/PwaDigitalGoods/explainer.md
 *
 * What those say, and what this file does with it:
 *  - window.getDigitalGoodsService('https://store.microsoft.com/billing') only
 *    works in a PWA installed from the Microsoft Store, on Windows (Edge
 *    134.0.3124.51 or later). Anywhere else it is missing or throws: that is
 *    "no store here", not an error.
 *  - The item ID is the add-on's Product ID in Partner Center (its
 *    InAppOfferToken). Ours is the same as the Play product: MS_PRO_ITEM_ID.
 *  - A purchase is a PaymentRequest with supportedMethods
 *    'https://store.microsoft.com/billing' and data { sku: itemId }. show()
 *    rejects when the buyer cancels.
 *  - A Durable add-on is never consumed. listPurchases() lists what the
 *    account owns, so it is both the check on launch and Restore purchase.
 *
 * Nothing here throws at the caller, the same as billing.ts.
 */

export const MS_BILLING_METHOD = 'https://store.microsoft.com/billing'
/** The add-on's Product ID in Partner Center. Must match it exactly. */
export const MS_PRO_ITEM_ID = 'theprints3d_pro_unlock'

interface ItemDetails {
  itemId: string
  title?: string
  price: { currency: string; value: string }
}
interface PurchaseDetails { itemId: string; purchaseToken: string }
interface DigitalGoodsService {
  getDetails(ids: string[]): Promise<ItemDetails[]>
  listPurchases(): Promise<PurchaseDetails[]>
}
type WithDigitalGoods = { getDigitalGoodsService?: (method: string) => Promise<DigitalGoodsService> }

let service: Promise<DigitalGoodsService | null> | null = null

/** The Store's billing service, or null where there is none (browser, Android). */
export function msService(): Promise<DigitalGoodsService | null> {
  if (service) return service
  service = (async () => {
    const w = (typeof window === 'undefined' ? {} : window) as WithDigitalGoods
    if (typeof w.getDigitalGoodsService !== 'function') return null
    try {
      return await w.getDigitalGoodsService(MS_BILLING_METHOD)
    } catch {
      return null
    }
  })()
  return service
}

/** For the tests: forget the service so the next call looks again. */
export function resetMsServiceForTests(): void { service = null }

/** The add-on as the Store has it, or null when it does not (not set up, or no store). */
export async function msProDetails(): Promise<ItemDetails | null> {
  const s = await msService()
  if (!s) return null
  try {
    const items = await s.getDetails([MS_PRO_ITEM_ID])
    return items.find((i) => i.itemId === MS_PRO_ITEM_ID) ?? null
  } catch {
    return null
  }
}

/** Whether this Microsoft account owns Pro; null when it could not be asked. */
export async function msOwnsPro(): Promise<boolean | null> {
  const s = await msService()
  if (!s) return null
  try {
    return (await s.listPurchases()).some((p) => p.itemId === MS_PRO_ITEM_ID)
  } catch {
    return null
  }
}

/** The price, worded for the buyer's own region and currency. */
export function msPriceText(d: ItemDetails, locale?: string): string | null {
  const v = Number(d.price?.value)
  if (!d.price?.currency || !Number.isFinite(v)) return null
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency: d.price.currency }).format(v)
  } catch {
    return null
  }
}

export type MsBuyResult =
  | { status: 'purchased' }
  | { status: 'cancelled' }
  | { status: 'unavailable' }
  | { status: 'error'; message: string }

/** Buy Pro through the Store's own purchase window. */
export async function msBuyPro(): Promise<MsBuyResult> {
  const s = await msService()
  if (!s || typeof PaymentRequest === 'undefined') return { status: 'unavailable' }
  const d = await msProDetails()
  if (!d) return { status: 'error', message: 'That upgrade is not available right now.' }
  let response: PaymentResponse
  try {
    // Method data only, exactly as Microsoft's sample builds it: the Store
    // shows its own item, price and checkout. (The DOM types still ask for a
    // second argument, which Edge does not need here.)
    const Ctor = PaymentRequest as unknown as new (m: PaymentMethodData[]) => PaymentRequest
    const request = new Ctor([{ supportedMethods: MS_BILLING_METHOD, data: { sku: d.itemId } }])
    response = await request.show()
  } catch (e) {
    // show() rejects when the buyer closes the Store window.
    const name = (e as { name?: string })?.name
    if (name === 'AbortError' || /cancel|abort/i.test(String((e as { message?: string })?.message ?? ''))) return { status: 'cancelled' }
    return { status: 'error', message: 'The Microsoft Store could not complete the purchase.' }
  }
  try { await response.complete('success') } catch { /* the Store has already recorded it */ }
  // Re-read rather than assume: the account's own list is the proof.
  const owned = await msOwnsPro()
  return owned
    ? { status: 'purchased' }
    : { status: 'error', message: 'The purchase went through but the unlock has not arrived yet. Try Restore purchase.' }
}
