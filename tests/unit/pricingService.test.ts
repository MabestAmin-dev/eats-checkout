import { newDb } from 'pg-mem'
import { PricingService } from '../../src/services/pricingService.js'
import { CurrencyService } from '../../src/services/currencyService.js'
import { TaxService } from '../../src/services/taxService.js'
import type { Config } from '../../src/config.js'
import type { CatalogItem } from '../../src/types.js'
import { setupMetrics } from '../../src/lib/metrics.js'

function createConfig(): Config {
  return {
    port: 0,
    databaseUrl: 'memory',
    baseCurrency: 'EUR',
    defaultTaxRegion: 'eu-nl',
    defaultTaxRate: 0.21,
    checkout: {
      idempotencyTtlHours: 24,
      defaultShippingCents: 350,
      expressShippingCents: 950,
    },
  }
}

describe('PricingService', () => {
  const db = newDb()
  const { Pool } = db.adapters.createPg()
  const pool = new Pool()

  beforeAll(async () => {
    const client = await pool.connect()
    await client.query(`
      CREATE TABLE currency_rates (
        base_currency TEXT NOT NULL,
        currency TEXT NOT NULL,
        rate NUMERIC NOT NULL,
        updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
        PRIMARY KEY (base_currency, currency)
      );
      CREATE TABLE tax_zones (
        region TEXT PRIMARY KEY,
        rate NUMERIC NOT NULL,
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `)
    client.release()
  })

  it('computes totals with percentage promotion and tax', async () => {
    const config = createConfig()
    const client = await pool.connect()
    const currencyService = new CurrencyService(client, config.baseCurrency)
    await currencyService.upsertRate('USD', 1.1)
    const taxService = new TaxService(client, config.defaultTaxRegion, config.defaultTaxRate)
    await taxService.upsert('us-ca', 0.0825)
    const service = new PricingService(config, currencyService, taxService)

    const catalog = new Map<string, CatalogItem>([
      ['burger', { sku: 'burger', title: 'Signature Burger', priceCents: 1200, currency: 'EUR', inventory: 100 }],
      ['fries', { sku: 'fries', title: 'Fries', priceCents: 400, currency: 'EUR', inventory: 100 }],
    ])

    const promotion = {
      code: 'SPRING10',
      percentageOff: 0.1,
    }

    const result = await service.price(
      [
        { sku: 'burger', qty: 2 },
        { sku: 'fries', qty: 1 },
      ],
      catalog,
      'USD',
      promotion,
      'express',
      { country: 'US', state: 'CA' },
    )

    expect(result.breakdown.subtotal.amountCents).toBeGreaterThan(0)
    expect(result.breakdown.discount.amountCents).toBeGreaterThan(0)
    expect(result.breakdown.tax.amountCents).toBeGreaterThan(0)
    expect(result.lineItems).toHaveLength(2)
    expect(result.appliedPromotion?.code).toBe('SPRING10')
  })

  it('caps discount to subtotal when amount off exceeds total', async () => {
    const config = createConfig()
    const client = await pool.connect()
    const currencyService = new CurrencyService(client, config.baseCurrency)
    const taxService = new TaxService(client, config.defaultTaxRegion, config.defaultTaxRate)
    const service = new PricingService(config, currencyService, taxService)
    const catalog = new Map<string, CatalogItem>([
      ['dessert', { sku: 'dessert', title: 'Dessert', priceCents: 500, currency: 'EUR', inventory: 2 }],
    ])

    const promotion = { code: 'GIFT', amountOffCents: 10_000 }

    const result = await service.price(
      [{ sku: 'dessert', qty: 1 }],
      catalog,
      'EUR',
      promotion,
      'standard',
    )

    expect(result.breakdown.discount.amountCents).toBe(500)
    expect(result.breakdown.total.amountCents).toBe(config.checkout.defaultShippingCents + result.breakdown.tax.amountCents)
  })
})
