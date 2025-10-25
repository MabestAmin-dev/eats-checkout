import request from 'supertest'
import { newDb } from 'pg-mem'
import { setupMetrics } from '../../src/lib/metrics.js'
import { createLogger } from '../../src/lib/logger.js'
import { CheckoutService } from '../../src/services/checkoutService.js'
import { createApp } from '../../src/app.js'
import type { Config } from '../../src/config.js'
import { runMigrations } from '../../src/db/migrations.js'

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

describe('Checkout API', () => {
  const db = newDb({ autoCreateForeignKeyIndices: true })
  const { Pool } = db.adapters.createPg()
  const pool = new Pool()
  const config = createConfig()
  const metrics = setupMetrics()
  const logger = createLogger()
  const checkoutService = new CheckoutService(pool as unknown as any, config, metrics.checkout, logger)
  const app = createApp({ checkoutService, metrics, config, pool: pool as unknown as any, logger })

  beforeAll(async () => {
    await runMigrations(pool as unknown as any)
  })

  it('processes a checkout and returns consistent idempotent result', async () => {
    await request(app)
      .put('/admin/catalog')
      .send({ sku: 'combo', title: 'Combo Meal', priceCents: 1500, currency: 'EUR', inventory: 5 })
      .expect(204)

    await request(app)
      .put('/admin/rates')
      .send({ currency: 'USD', rate: 1.1 })
      .expect(204)

    await request(app)
      .put('/admin/taxes')
      .send({ region: 'us-ca', rate: 0.0825 })
      .expect(204)

    const preview = await request(app)
      .post('/checkout/preview')
      .send({
        userId: 'user-1',
        items: [{ sku: 'combo', qty: 2 }],
        currency: 'USD',
        shippingOption: 'express',
        shippingAddress: { country: 'US', state: 'CA' },
      })
      .expect(200)

    expect(preview.body.breakdown.total.amountCents).toBeGreaterThan(0)

    const idempotencyKey = 'key-123'
    const first = await request(app)
      .post('/checkout')
      .set('Idempotency-Key', idempotencyKey)
      .send({
        userId: 'user-1',
        items: [{ sku: 'combo', qty: 2 }],
        currency: 'USD',
        shippingOption: 'express',
        shippingAddress: { country: 'US', state: 'CA' },
        discountCode: null,
      })
      .expect(201)

    const second = await request(app)
      .post('/checkout')
      .set('Idempotency-Key', idempotencyKey)
      .send({
        userId: 'user-1',
        items: [{ sku: 'combo', qty: 2 }],
        currency: 'USD',
        shippingOption: 'express',
        shippingAddress: { country: 'US', state: 'CA' },
      })
      .expect(201)

    expect(second.body).toEqual(first.body)

    const orders = await request(app)
      .get('/users/user-1/orders')
      .expect(200)

    expect(orders.body.orders).toHaveLength(1)
    expect(orders.body.orders[0].items[0].sku).toBe('combo')

    await request(app)
      .put('/admin/catalog')
      .send({ sku: 'combo', title: 'Combo Meal', priceCents: 1500, currency: 'EUR', inventory: 0 })
      .expect(204)

    await request(app)
      .post('/checkout')
      .set('Idempotency-Key', 'key-124')
      .send({
        userId: 'user-2',
        items: [{ sku: 'combo', qty: 1 }],
        currency: 'EUR',
      })
      .expect(409)
  })
})
