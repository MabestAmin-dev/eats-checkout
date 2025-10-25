import process from 'node:process'

export interface Config {
  port: number
  databaseUrl: string
  baseCurrency: string
  defaultTaxRegion: string
  defaultTaxRate: number
  checkout: {
    idempotencyTtlHours: number
    defaultShippingCents: number
    expressShippingCents: number
  }
}

export function loadConfig(): Config {
  return {
    port: Number(process.env.PORT ?? 3000),
    databaseUrl: process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/checkout',
    baseCurrency: process.env.BASE_CURRENCY ?? 'EUR',
    defaultTaxRegion: process.env.DEFAULT_TAX_REGION ?? 'eu-nl',
    defaultTaxRate: Number(process.env.DEFAULT_TAX_RATE ?? 0.21),
    checkout: {
      idempotencyTtlHours: Number(process.env.IDEMPOTENCY_TTL_HOURS ?? 24),
      defaultShippingCents: Number(process.env.DEFAULT_SHIPPING_CENTS ?? 350),
      expressShippingCents: Number(process.env.EXPRESS_SHIPPING_CENTS ?? 950),
    },
  }
}
