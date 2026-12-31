import { beforeEach, describe, expect, it, vi } from 'vitest'

// The Windows app from the Microsoft Store: not Android, and Edge offers the
// Store's billing service. Everything the Store does is faked here.
vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => 'web', isNativePlatform: () => false } }))
const memory = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => { memory.set(k, v) },
  removeItem: (k: string) => { memory.delete(k) },
})

const store = {
  items: [] as { itemId: string; price: { currency: string; value: string } }[],
  owned: [] as { itemId: string; purchaseToken: string }[],
  showResult: 'paid' as 'paid' | 'cancel' | 'fail',
}
const fakeService = {
  getDetails: vi.fn(async (ids: string[]) => store.items.filter((i) => ids.includes(i.itemId))),
  listPurchases: vi.fn(async () => store.owned),
}
class FakePaymentRequest {
  methods: unknown
  constructor(methods: unknown) { this.methods = methods }
  async show() {
    if (store.showResult === 'cancel') throw Object.assign(new Error('User closed it'), { name: 'AbortError' })
    if (store.showResult === 'fail') throw new Error('Card declined')
    store.owned = [{ itemId: 'theprints3d_pro_unlock', purchaseToken: 't1' }]
    return { complete: async () => {} }
  }
}

async function load(withStore: boolean) {
  vi.resetModules()
  memory.clear()
  vi.stubGlobal('window', withStore ? { getDigitalGoodsService: vi.fn(async () => fakeService) } : {})
  vi.stubGlobal('PaymentRequest', FakePaymentRequest)
  return import('./billing')
}

const PRO = { itemId: 'theprints3d_pro_unlock', price: { currency: 'CAD', value: '24.99' } }

describe('Pro in the Microsoft Store app', () => {
  beforeEach(() => {
    store.items = [PRO]
    store.owned = []
    store.showResult = 'paid'
  })

  it('stays out of the way in a browser tab', async () => {
    const b = await load(false)
    expect(await b.refreshEntitlement()).toBeNull()
    expect(b.billingProvider()).toBe('none')
    expect(b.billingAvailable()).toBe(false)
    expect(await b.purchasePro()).toEqual({ status: 'unavailable' })
  })

  it('sells through the Store once the add-on exists', async () => {
    const b = await load(true)
    expect(await b.refreshEntitlement()).toBe(false)
    expect(b.billingProvider()).toBe('microsoft')
    expect(b.billingAvailable()).toBe(true)
    expect(await b.getProPrice()).toMatch(/24\.99/)
    expect(await b.purchasePro()).toEqual({ status: 'purchased', isPro: true })
    expect(b.readCachedPro()).toBe(true)
  })

  it('has nothing to sell before the add-on exists in Partner Center', async () => {
    store.items = []
    const b = await load(true)
    expect(await b.refreshEntitlement()).toBeNull()
    expect(b.billingProvider()).toBe('microsoft')
    expect(b.billingAvailable()).toBe(false)
  })

  it('treats closing the Store window as a cancel', async () => {
    store.showResult = 'cancel'
    const b = await load(true)
    await b.refreshEntitlement()
    expect(await b.purchasePro()).toEqual({ status: 'cancelled' })
  })

  it('passes a Store error on', async () => {
    store.showResult = 'fail'
    const b = await load(true)
    await b.refreshEntitlement()
    expect(await b.purchasePro()).toEqual({ status: 'error', message: 'Card declined' })
  })

  it('restores an earlier purchase on a new PC', async () => {
    store.owned = [{ itemId: 'theprints3d_pro_unlock', purchaseToken: 't0' }]
    const b = await load(true)
    expect(await b.restorePro()).toEqual({ status: 'restored', isPro: true })
  })

  it('never takes Pro away when the Store does not answer', async () => {
    const b = await load(true)
    memory.set('theprints3d.pro', '1')
    fakeService.listPurchases.mockRejectedValueOnce(new Error('offline'))
    expect(await b.refreshEntitlement()).toBeNull()
    expect(b.readCachedPro()).toBe(true)
  })
})
