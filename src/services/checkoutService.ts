import process from 'node:process'
import { v4 as uuidv4 } from 'uuid'
import type { Pool, PoolClient } from 'pg'
import type { CheckoutPayload, OrderRecord } from '../types.js'
import { CatalogService } from './catalogService.js'
import { PromotionService } from './promotionService.js'
import { CurrencyService } from './currencyService.js'
import { TaxService } from './taxService.js'
import { PricingService, type PricingResult } from './pricingService.js'
import type { Config } from '../config.js'
import type { CheckoutMetrics } from '../lib/metrics.js'
import type { Logger } from '../lib/logger.js'

export interface CheckoutResult {
  order: OrderRecord
  pricing: PricingResult
  idempotencyKey: string
}

interface ServiceBundle {
  catalog: CatalogService
  promotion: PromotionService
  currency: CurrencyService
  tax: TaxService
  pricing: PricingService
}

export class CheckoutService {
  constructor(
    private readonly pool: Pool,
    private readonly config: Config,
    private readonly metrics: CheckoutMetrics,
    private readonly logger: Logger,
  ) {}

  private createServiceBundle(client: PoolClient): ServiceBundle {
    const currency = new CurrencyService(client, this.config.baseCurrency)
    const tax = new TaxService(client, this.config.defaultTaxRegion, this.config.defaultTaxRate)
    return {
      catalog: new CatalogService(client),
      promotion: new PromotionService(client),
      currency,
      tax,
      pricing: new PricingService(this.config, currency, tax),
    }
  }

  async preview(payload: CheckoutPayload): Promise<PricingResult> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      const services = this.createServiceBundle(client)
      const catalog = await services.catalog.getItemsForCheckout(payload.items)
      const promotion = payload.discountCode
        ? await services.promotion.findActive(payload.discountCode, new Date())
        : null
      const pricing = await services.pricing.price(
        payload.items,
        catalog,
        payload.currency,
        promotion,
        payload.shippingOption,
        payload.shippingAddress,
      )
      await client.query('ROLLBACK')
      return pricing
    } catch (error) {
      await client.query('ROLLBACK').catch(() => null)
      throw error
    } finally {
      client.release()
    }
  }

  async checkout(idempotencyKey: string, payload: CheckoutPayload): Promise<CheckoutResult> {
    const start = process.hrtime.bigint()
    this.metrics.attempts.inc({ currency: payload.currency })
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')

      const lock = await client.query(
        'INSERT INTO idempotency(key, created_at) VALUES ($1, NOW()) ON CONFLICT (key) DO NOTHING RETURNING key',
        [idempotencyKey],
      )
      if (lock.rowCount === 0) {
        const prev = await client.query('SELECT response FROM responses WHERE key=$1', [idempotencyKey])
        await client.query('ROLLBACK')
        if (prev.rowCount > 0) {
          return prev.rows[0].response as CheckoutResult
        }
        throw new Error('idempotent_retry_conflict')
      }

      const services = this.createServiceBundle(client)
      const catalog = await services.catalog.getItemsForCheckout(payload.items)
      const promotion = payload.discountCode
        ? await services.promotion.findActive(payload.discountCode, new Date())
        : null

      const pricing = await services.pricing.price(
        payload.items,
        catalog,
        payload.currency,
        promotion,
        payload.shippingOption,
        payload.shippingAddress,
      )

      try {
        await services.catalog.decrementInventory(payload.items)
      } catch (err) {
        for (const item of payload.items) {
          this.metrics.inventoryRejects.inc({ sku: item.sku })
        }
        throw err
      }

      const orderId = uuidv4()
      await client.query(
        `INSERT INTO orders (
          id, user_id, subtotal_cents, discount_cents, tax_cents, shipping_cents, total_cents, currency,
          status, promo_code, shipping_option, shipping_address, billing_address, metadata, client_reference_id,
          notes, idempotency_key
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
        [
          orderId,
          payload.userId,
          pricing.breakdown.subtotal.amountCents,
          pricing.breakdown.discount.amountCents,
          pricing.breakdown.tax.amountCents,
          pricing.breakdown.shipping.amountCents,
          pricing.breakdown.total.amountCents,
          payload.currency,
          'confirmed',
          pricing.appliedPromotion?.code ?? null,
          payload.shippingOption,
          payload.shippingAddress ? JSON.stringify(payload.shippingAddress) : null,
          payload.billingAddress ? JSON.stringify(payload.billingAddress) : null,
          JSON.stringify(payload.metadata ?? {}),
          payload.clientReferenceId ?? null,
          payload.notes ?? null,
          idempotencyKey,
        ],
      )

      for (const item of pricing.lineItems) {
        await client.query(
          `INSERT INTO order_items(order_id, sku, title, quantity, unit_price_cents, total_price_cents, currency)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [
            orderId,
            item.sku,
            item.title,
            item.quantity,
            item.unitPriceCents,
            item.totalPriceCents,
            item.currency,
          ],
        )
      }

      if (pricing.appliedPromotion) {
        await services.promotion.incrementUsage(pricing.appliedPromotion.code)
        this.metrics.promotions.inc({ code: pricing.appliedPromotion.code })
      }

      const record = await this.getOrderRecord(client, orderId)

      await client.query('INSERT INTO responses(key, response) VALUES ($1, $2)', [
        idempotencyKey,
        JSON.stringify({ order: record, pricing }),
      ])

      await client.query('COMMIT')

      this.metrics.successes.inc({ currency: payload.currency })
      const elapsed = Number(process.hrtime.bigint() - start) / 1e9
      this.metrics.latency.observe(elapsed)
  this.metrics.valueHistogram.labels(payload.currency).observe(pricing.breakdown.total.amountCents)

      return { order: record, pricing, idempotencyKey }
    } catch (error) {
      await client.query('ROLLBACK').catch(() => null)
      this.logger.error({ err: error }, 'checkout failed')
      const reason = error instanceof Error ? error.message : 'unknown'
      this.metrics.failures.inc({ currency: payload.currency, reason })
      throw error
    } finally {
      client.release()
    }
  }

  async getOrderRecord(client: PoolClient, orderId: string): Promise<OrderRecord> {
    const orderRes = await client.query(
      `SELECT id, user_id, subtotal_cents, discount_cents, tax_cents, shipping_cents, total_cents,
              currency, status, promo_code, shipping_option, shipping_address, billing_address,
              metadata, client_reference_id, notes, created_at
       FROM orders WHERE id = $1`,
      [orderId],
    )
    if (orderRes.rowCount === 0) {
      throw new Error('order_not_found')
    }
    const row = orderRes.rows[0]
    const itemsRes = await client.query(
      `SELECT sku, title, quantity, unit_price_cents, total_price_cents, currency
       FROM order_items WHERE order_id = $1`,
      [orderId],
    )

    return {
      id: row.id,
      userId: row.user_id,
      promoCode: row.promo_code ?? undefined,
      shippingOption: row.shipping_option,
      shippingAddress: row.shipping_address ?? undefined,
      billingAddress: row.billing_address ?? undefined,
      metadata: row.metadata ?? undefined,
      createdAt: new Date(row.created_at),
      subtotal: { amountCents: Number(row.subtotal_cents), currency: row.currency },
      discount: { amountCents: Number(row.discount_cents), currency: row.currency },
      tax: { amountCents: Number(row.tax_cents), currency: row.currency },
      shipping: { amountCents: Number(row.shipping_cents), currency: row.currency },
      total: { amountCents: Number(row.total_cents), currency: row.currency },
      items: itemsRes.rows.map((item: any) => ({
        sku: item.sku,
        title: item.title,
        quantity: Number(item.quantity),
        unitPriceCents: Number(item.unit_price_cents),
        totalPriceCents: Number(item.total_price_cents),
        currency: item.currency,
      })),
    }
  }

  async listOrdersForUser(userId: string): Promise<OrderRecord[]> {
    const client = await this.pool.connect()
    try {
      const res = await client.query('SELECT id FROM orders WHERE user_id = $1 ORDER BY created_at DESC', [userId])
      const orders: OrderRecord[] = []
      for (const row of res.rows) {
        orders.push(await this.getOrderRecord(client, row.id))
      }
      return orders
    } finally {
      client.release()
    }
  }

  async getOrder(orderId: string): Promise<OrderRecord> {
    const client = await this.pool.connect()
    try {
      return await this.getOrderRecord(client, orderId)
    } finally {
      client.release()
    }
  }
}
