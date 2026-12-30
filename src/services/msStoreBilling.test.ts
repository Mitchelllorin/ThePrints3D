/**
 * The Windows unlock, against a stand-in Microsoft Store built to Microsoft's
 * documented shapes (getDetails, listPurchases, PaymentRequest with sku).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => 'web', isNativePlatform: () => false } }))

import { MS_BILLING_METHOD, MS_PRO_ITEM_ID, msBuyPro, msOwnsPro, msPriceText, msProDetails, resetMsServiceForTests } from './msStoreBilling'
import { billingAvailable, getProPrice, purchasePro, refreshEntitlement, restorePro, storeName } from './billing'

type W = Record<string, unknown>
const w = globalThis as unknown as W

let owned: string[]
let lastRequest: { methods: unknown[] } | null
let showResult: 'pay' | 'cancel'

function installStore(withAddOn = true) {
  w.window = w
  w.getDigitalGoodsService = vi.fn(async (method: string) => {
    if (method !== MS_BILLING_METHOD) throw new Error('unsupported')
    return {
      getDetails: async (ids: string[]) => (withAddOn ? ids.filter((i) => i === MS_PRO_ITEM_ID).map((itemId) => ({ itemId, title: 'Pro', price: { currency: 'CAD', value: '19.99' } })) : []),
      listPurchases: async () => owned.map((itemId) => ({ itemId, purchaseToken: itemId })),
    }
  })
  w.PaymentRequest = class {
    constructor(methods: unknown[]) { lastRequest = { methods } }
    async show() {
      if (showResult === 'cancel') { const e = new Error('User closed'); e.name = 'AbortError'; throw e }
      owned.push(MS_PRO_ITEM_ID)
      return { complete: async () => undefined }
    }
  }
}

beforeEach(() => {
  owned = []
  lastRequest = null
  showResult = 'pay'
  resetMsServiceForTests()
  try { localStorage.removeItem('theprints3d.pro') } catch { /* none */ }
})
afterEach(() => {
  delete w.getDigitalGoodsService
  delete w.PaymentRequest
})

describe('Microsoft Store billing', () => {
  it('is simply absent in a browser', async () => {
    expect(await msProDetails()).toBeNull()
    expect(await msOwnsPro()).toBeNull()
    expect((await msBuyPro()).status).toBe('unavailable')
  })

  it('buys with the documented method and sku, then reads ownership back', async () => {
    installStore()
    const r = await msBuyPro()
    expect(r.status).toBe('purchased')
    expect(lastRequest?.methods).toEqual([{ supportedMethods: 'https://store.microsoft.com/billing', data: { sku: MS_PRO_ITEM_ID } }])
    expect(await msOwnsPro()).toBe(true)
  })

  it('a closed Store window is a cancel, not an error', async () => {
    installStore()
    showResult = 'cancel'
    expect((await msBuyPro()).status).toBe('cancelled')
  })

  it('words the price for the buyer', () => {
    expect(msPriceText({ itemId: 'x', price: { currency: 'CAD', value: '19.99' } }, 'en-CA')).toBe('$19.99')
  })
})

describe('billing on Windows goes to the Microsoft Store', () => {
  it('arms, sells and restores through it', async () => {
    installStore()
    expect(await refreshEntitlement()).toBe(false)
    expect(billingAvailable()).toBe(true)
    expect(storeName()).toBe('Microsoft Store')
    expect(await getProPrice()).toMatch(/19\.99/)
    expect((await purchasePro()).status).toBe('purchased')
    expect(await restorePro()).toEqual({ status: 'restored', isPro: true })
  })

  it('an add-on not set up yet leaves billing off', async () => {
    installStore(false)
    expect(await refreshEntitlement()).toBeNull()
    expect((await restorePro()).status).toBe('unavailable')
  })
})
