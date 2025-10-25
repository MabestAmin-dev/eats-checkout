import express from 'express'
import type { Pool } from 'pg'
import { ZodError } from 'zod'
import { CheckoutSchema, CatalogItemSchema, PromotionSchema, RateSchema, TaxSchema } from './schemas.js'
import type { CheckoutService } from './services/checkoutService.js'
import type { MetricsBundle } from './lib/metrics.js'
import type { Config } from './config.js'
import type { Logger } from './lib/logger.js'
import { CatalogService } from './services/catalogService.js'
import { PromotionService } from './services/promotionService.js'
import { CurrencyService } from './services/currencyService.js'
import { TaxService } from './services/taxService.js'

interface AppDeps {
  checkoutService: CheckoutService
  metrics: MetricsBundle
  config: Config
  pool: Pool
  logger: Logger
}

type AsyncHandler<P = express.ParamsDictionary, ResBody = any, ReqBody = any, ReqQuery = any> = (
  req: express.Request<P, ResBody, ReqBody, ReqQuery>,
  res: express.Response<ResBody>,
  next: express.NextFunction,
) => Promise<unknown>

function asyncHandler<P, ResBody, ReqBody, ReqQuery>(handler: AsyncHandler<P, ResBody, ReqBody, ReqQuery>): express.RequestHandler<P, ResBody, ReqBody, ReqQuery> {
  return (
    req: express.Request<P, ResBody, ReqBody, ReqQuery>,
    res: express.Response<ResBody>,
    next: express.NextFunction,
  ) => {
    Promise.resolve(handler(req, res, next)).catch(next)
  }
}

export function createApp(deps: AppDeps) {
  const app = express()
  app.use(express.json())

  app.get('/health', asyncHandler(async (_req: express.Request, res: express.Response) => {
    try {
      await deps.pool.query('SELECT 1')
      res.json({ ok: true, services: { database: 'up' } })
    } catch (err) {
      deps.logger.error({ err }, 'healthcheck failed')
      res.status(503).json({ ok: false })
    }
  }))

  app.get('/metrics', asyncHandler(async (_req: express.Request, res: express.Response) => {
    const output = await deps.metrics.registry.metrics()
    res.setHeader('Content-Type', deps.metrics.registry.contentType)
    res.send(output)
  }))

  app.post('/checkout/preview', asyncHandler(async (req: express.Request, res: express.Response) => {
    const parsed = CheckoutSchema.parse(req.body)
    const payload = {
      ...parsed,
      currency: parsed.currency.toUpperCase(),
      discountCode: parsed.discountCode?.toUpperCase(),
    }
    const pricing = await deps.checkoutService.preview(payload)
    res.json({
      breakdown: pricing.breakdown,
      lineItems: pricing.lineItems,
      promotion: pricing.appliedPromotion?.code ?? null,
    })
  }))

  app.post('/checkout', asyncHandler(async (req: express.Request, res: express.Response) => {
    const idempotencyKey = req.header('Idempotency-Key')
    if (!idempotencyKey) {
      return res.status(400).json({ error: 'missing_idempotency_key' })
    }
    const parsed = CheckoutSchema.parse(req.body)
    const payload = {
      ...parsed,
      currency: parsed.currency.toUpperCase(),
      discountCode: parsed.discountCode?.toUpperCase(),
    }
    const result = await deps.checkoutService.checkout(idempotencyKey, payload)
    res.status(201).json(result)
  }))

  app.get('/orders/:orderId', asyncHandler(async (req: express.Request<{ orderId: string }>, res: express.Response) => {
    const order = await deps.checkoutService.getOrder(req.params.orderId)
    res.json(order)
  }))

  app.get('/users/:userId/orders', asyncHandler(async (req: express.Request<{ userId: string }>, res: express.Response) => {
    const orders = await deps.checkoutService.listOrdersForUser(req.params.userId)
    res.json({ orders })
  }))

  app.put('/admin/catalog', asyncHandler(async (req: express.Request, res: express.Response) => {
    const items = Array.isArray(req.body) ? req.body : [req.body]
    const parsed = items.map((item: unknown) => CatalogItemSchema.parse(item))
    const client = await deps.pool.connect()
    try {
      await client.query('BEGIN')
      const catalog = new CatalogService(client)
      for (const item of parsed) {
        await catalog.upsertItem(item)
      }
      await client.query('COMMIT')
      res.status(204).send()
    } catch (err) {
      await client.query('ROLLBACK').catch(() => null)
      throw err
    } finally {
      client.release()
    }
  }))

  app.put('/admin/promotions', asyncHandler(async (req: express.Request, res: express.Response) => {
    const promos = Array.isArray(req.body) ? req.body : [req.body]
    const parsed = promos.map((promo: unknown) => PromotionSchema.parse(promo))
    const client = await deps.pool.connect()
    try {
      await client.query('BEGIN')
      const service = new PromotionService(client)
      for (const promo of parsed) {
        await service.upsertPromotion(promo)
      }
      await client.query('COMMIT')
      res.status(204).send()
    } catch (err) {
      await client.query('ROLLBACK').catch(() => null)
      throw err
    } finally {
      client.release()
    }
  }))

  app.put('/admin/rates', asyncHandler(async (req: express.Request, res: express.Response) => {
    const rates = Array.isArray(req.body) ? req.body : [req.body]
    const parsed = rates.map((rate: unknown) => RateSchema.parse(rate))
    const client = await deps.pool.connect()
    try {
      await client.query('BEGIN')
      const service = new CurrencyService(client, deps.config.baseCurrency)
      for (const rate of parsed) {
        await service.upsertRate(rate.currency, rate.rate)
      }
      await client.query('COMMIT')
      res.status(204).send()
    } catch (err) {
      await client.query('ROLLBACK').catch(() => null)
      throw err
    } finally {
      client.release()
    }
  }))

  app.put('/admin/taxes', asyncHandler(async (req: express.Request, res: express.Response) => {
    const taxes = Array.isArray(req.body) ? req.body : [req.body]
    const parsed = taxes.map((tax: unknown) => TaxSchema.parse(tax))
    const client = await deps.pool.connect()
    try {
      await client.query('BEGIN')
      const service = new TaxService(client, deps.config.defaultTaxRegion, deps.config.defaultTaxRate)
      for (const tax of parsed) {
        await service.upsert(tax.region, tax.rate)
      }
      await client.query('COMMIT')
      res.status(204).send()
    } catch (err) {
      await client.query('ROLLBACK').catch(() => null)
      throw err
    } finally {
      client.release()
    }
  }))

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    deps.logger.error({ err }, 'request failed')
    if (err instanceof ZodError) {
      const details = (err as ZodError).flatten()
      return res.status(400).json({ error: 'invalid_payload', details })
    }
    if (err instanceof Error) {
      if (err.message.startsWith('inventory_shortage:')) {
        const sku = err.message.split(':')[1]
        return res.status(409).json({ error: 'inventory_shortage', sku })
      }
      if (err.message === 'idempotent_retry_conflict') {
        return res.status(409).json({ error: 'inflight' })
      }
      if (err.message.startsWith('unknown_sku:')) {
        return res.status(404).json({ error: 'unknown_sku', sku: err.message.split(':')[1] })
      }
    }
    res.status(500).json({ error: 'internal_error' })
  })

  return app
}
