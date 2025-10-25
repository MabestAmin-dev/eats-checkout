import { roundToCents } from '../utils/money.js'
import type { CatalogItem, CheckoutItemInput, PricingBreakdown } from '../types.js'
import type { Promotion } from '../types.js'
import type { CurrencyService } from './currencyService.js'
import type { TaxService } from './taxService.js'
import type { Config } from '../config.js'

export interface PricedLineItem {
  sku: string
  title: string
  quantity: number
  unitPriceCents: number
  totalPriceCents: number
  currency: string
}

export interface PricingResult {
  breakdown: PricingBreakdown
  lineItems: PricedLineItem[]
  appliedPromotion?: Promotion
}

export class PricingService {
  constructor(
    private readonly cfg: Config,
    private readonly currencyService: CurrencyService,
    private readonly taxService: TaxService,
  ) {}

  async price(
    items: CheckoutItemInput[],
    catalog: Map<string, CatalogItem>,
    reqCurrency: string,
    promotion: Promotion | null,
    shippingOption: 'standard' | 'express',
    shippingAddress?: { country: string; state?: string },
  ): Promise<PricingResult> {
    if (items.length === 0) {
      throw new Error('empty_cart')
    }

    const rates = await this.currencyService.preloadRates()
    const lineItems: PricedLineItem[] = []
    let subtotal = 0

    for (const item of items) {
      const catalogItem = catalog.get(item.sku)
      if (!catalogItem) {
        throw new Error(`unknown_sku:${item.sku}`)
      }
      const convertedUnit = this.currencyService.convert(
        catalogItem.priceCents,
        catalogItem.currency,
        reqCurrency,
        rates,
      )
      const total = convertedUnit * item.qty
      subtotal += total
      lineItems.push({
        sku: item.sku,
        title: catalogItem.title,
        quantity: item.qty,
        unitPriceCents: convertedUnit,
        totalPriceCents: total,
        currency: reqCurrency,
      })
    }

    const shippingBase = shippingOption === 'express'
      ? this.cfg.checkout.expressShippingCents
      : this.cfg.checkout.defaultShippingCents
    const shippingCents = this.currencyService.convert(shippingBase, this.cfg.baseCurrency, reqCurrency, rates)

    let discountCents = 0
    let appliedPromotion: Promotion | undefined
    if (promotion) {
      const eligibleSkus = promotion.appliesToSkus?.length ? new Set(promotion.appliesToSkus) : null
      const eligibleSubtotal = lineItems
        .filter((li) => !eligibleSkus || eligibleSkus.has(li.sku))
        .reduce((acc, li) => acc + li.totalPriceCents, 0)
      if (eligibleSubtotal > 0) {
        if (promotion.percentageOff != null) {
          discountCents += roundToCents(eligibleSubtotal * promotion.percentageOff)
        }
        if (promotion.amountOffCents != null) {
          const amount = this.currencyService.convert(
            promotion.amountOffCents,
            this.cfg.baseCurrency,
            reqCurrency,
            rates,
          )
          discountCents += amount
        }
        appliedPromotion = promotion
      }
    }
    discountCents = Math.min(discountCents, subtotal)

    const taxRate = await this.taxService.resolveRate(shippingAddress)
    const taxableAmount = Math.max(subtotal - discountCents, 0)
    const taxBase = this.currencyService.convert(
      roundToCents(taxableAmount * taxRate),
      reqCurrency,
      reqCurrency,
      rates,
    )

    const total = subtotal - discountCents + shippingCents + taxBase

    const breakdown: PricingBreakdown = {
      subtotal: { amountCents: subtotal, currency: reqCurrency },
      discount: { amountCents: discountCents, currency: reqCurrency },
      tax: { amountCents: taxBase, currency: reqCurrency },
      shipping: { amountCents: shippingCents, currency: reqCurrency },
      total: { amountCents: total, currency: reqCurrency },
    }

    return { breakdown, lineItems, appliedPromotion }
  }
}
