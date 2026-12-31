/**
 * MICROSOFT STORE BILLING — the same one-time Pro unlock, sold in the Windows app.
 *
 * The Windows app is this web build, installed from the Microsoft Store with a
 * PWABuilder package. It has no Google Play, so it sells through the Store with
 * the Digital Goods API, the way Microsoft documents for Store web apps:
 * https://learn.microsoft.com/en-us/microsoft-edge/progressive-web-apps/how-to/digital-goods-api
 *
 *  - The service only exists in Edge, on Windows, in a copy installed from the
 *    Store. In any browser tab it is missing or refuses, and this file says
 *    "not here" so the browser copy stays exactly as it was.
 *  - The item ID is the add-on's Product ID in Partner Center. It is the same
 *    ID as the Play product, theprints3d_pro_unlock, so one name covers both
 *    stores. The add-on must be a Durable add-on that never expires.
 *  - A durable unlock is never consumed. Ownership is whatever listPurchases()
 *    says, re-read on every launch, the same way Play's own record is the proof.
 *
 * Nothing here throws at the caller.
 */

export const MS_BILLING_METHOD = 'https://store.microsoft.com/billing'

export type MsItem = { itemId: string; title?: string; price?: { currency: string; value: string } }
export type MsPurchase = { itemId: string; purchaseToken?: string }
export type MsService = {
  getDetails(itemIds: string[]): Promise<MsItem[]>
  listPurchases(): Promise<MsPurchase[]>
}

type WindowWithDigitalGoods = Window & {
  getDigitalGoodsService?: (method: string) => Promise<MsService>
}

let asking: Promise<MsService | null> | null = null
let service: MsService | null = null

/**
 * The Store's billing service, or null when this copy was not installed from
 * the Microsoft Store. Asked once per launch.
 */
export function msService(): Promise<MsService | null> {
  if (service) return Promise.resolve(service)
  if (asking) return asking
  asking = (async () => {
    try {
      const w = (typeof window !== 'undefined' ? window : undefined) as WindowWithDigitalGoods | undefined
      if (!w || typeof w.getDigitalGoodsService !== 'function') return null
      service = await w.getDigitalGoodsService(MS_BILLING_METHOD)
      return service ?? null
    } catch {
      return null
    } finally {
      asking = null
    }
  })()
  return asking
}

/** The Store's own answer for one item, or null if the Store does not know it yet. */
export async function msItem(svc: MsService, itemId: string): Promise<MsItem | null> {
  const items = await svc.getDetails([itemId])
  return (items ?? []).find((i) => i && i.itemId === itemId) ?? null
}

/** Whether this Microsoft account owns the item. Throws only if the Store call fails. */
export async function msOwns(svc: MsService, itemId: string): Promise<boolean> {
  const list = await svc.listPurchases()
  return (list ?? []).some((p) => p && p.itemId === itemId)
}

/** The price as the Store gives it, in the user's own currency format. */
export function msPrice(item: MsItem | null): string | null {
  if (!item?.price) return null
  const value = Number(item.price.value)
  if (!Number.isFinite(value)) return null
  try {
    const locale = typeof navigator !== 'undefined' ? navigator.language : undefined
    return new Intl.NumberFormat(locale, { style: 'currency', currency: item.price.currency }).format(value)
  } catch {
    return null
  }
}

export type MsBuyResult = 'paid' | 'cancelled' | { error: string }

/**
 * Open the Store's own purchase window for the item. The Store takes the
 * payment; the app never sees a card.
 */
export async function msBuy(itemId: string): Promise<MsBuyResult> {
  if (typeof PaymentRequest === 'undefined') return { error: 'The Microsoft Store purchase window is not available here.' }
  const methods = [{ supportedMethods: MS_BILLING_METHOD, data: { sku: itemId } }]
  let request: PaymentRequest
  try {
    // Microsoft's guide passes the method alone. Older Edge builds still want
    // the details argument, so a zero placeholder goes with it as a fallback.
    request = new (PaymentRequest as unknown as new (m: unknown) => PaymentRequest)(methods)
  } catch {
    try {
      request = new PaymentRequest(methods, { total: { label: 'Total', amount: { currency: 'USD', value: '0' } } })
    } catch (e) {
      return { error: describe(e) }
    }
  }
  try {
    const response = await request.show()
    try { await response.complete('success') } catch { /* the Store already closed it */ }
    return 'paid'
  } catch (e) {
    const name = e && typeof e === 'object' ? (e as { name?: string }).name : undefined
    if (name === 'AbortError') return 'cancelled'
    const message = describe(e)
    return /cancel/i.test(message) ? 'cancelled' : { error: message }
  }
}

function describe(e: unknown): string {
  return e && typeof e === 'object' && typeof (e as { message?: string }).message === 'string'
    ? (e as { message: string }).message
    : 'Something went wrong talking to the Microsoft Store.'
}

/** Tests only: forget the service between cases. */
export function __resetMsBillingForTests(): void {
  asking = null
  service = null
}
