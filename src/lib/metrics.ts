import client from 'prom-client'

export interface CheckoutMetrics {
  attempts: client.Counter<string>
  successes: client.Counter<string>
  failures: client.Counter<string>
  promotions: client.Counter<string>
  inventoryRejects: client.Counter<string>
  valueHistogram: client.Histogram<string>
  latency: client.Histogram<string>
}

export interface MetricsBundle {
  registry: client.Registry
  checkout: CheckoutMetrics
}

export function setupMetrics(): MetricsBundle {
  const registry = new client.Registry()
  client.collectDefaultMetrics({ register: registry })

  const attempts = new client.Counter({
    name: 'checkout_attempts_total',
    help: 'Total checkout requests received',
    labelNames: ['currency'],
    registers: [registry],
  })

  const successes = new client.Counter({
    name: 'checkout_success_total',
    help: 'Checkout operations that completed successfully',
    labelNames: ['currency'],
    registers: [registry],
  })

  const failures = new client.Counter({
    name: 'checkout_failures_total',
    help: 'Checkout operations that failed',
    labelNames: ['currency', 'reason'],
    registers: [registry],
  })

  const promotions = new client.Counter({
    name: 'checkout_promotions_applied_total',
    help: 'Promotions applied to orders',
    labelNames: ['code'],
    registers: [registry],
  })

  const inventoryRejects = new client.Counter({
    name: 'checkout_inventory_rejects_total',
    help: 'Checkout requests rejected due to insufficient inventory',
    labelNames: ['sku'],
    registers: [registry],
  })

  const valueHistogram = new client.Histogram({
    name: 'checkout_order_value',
    help: 'Histogram of total order value in cents',
    labelNames: ['currency'],
    buckets: [500, 1500, 3000, 5000, 7500, 10000, 15000, 20000, 50000],
    registers: [registry],
  })

  const latency = new client.Histogram({
    name: 'checkout_latency_seconds',
    help: 'Checkout end-to-end latency in seconds',
    buckets: [0.1, 0.2, 0.3, 0.5, 0.75, 1, 1.5, 2, 3],
    registers: [registry],
  })

  return {
    registry,
    checkout: {
      attempts,
      successes,
      failures,
      promotions,
      inventoryRejects,
      valueHistogram,
      latency,
    },
  }
}
