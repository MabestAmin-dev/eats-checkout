import type { PoolClient } from 'pg'

export interface CheckoutItemInput {
  sku: string
  qty: number
}

export interface Money {
  amountCents: number
  currency: string
}

export interface CatalogItem {
  sku: string
  title: string
  priceCents: number
  currency: string
  inventory: number
  attributes?: Record<string, unknown>
}

export interface Promotion {
  code: string
  description?: string
  percentageOff?: number
  amountOffCents?: number
  appliesToSkus?: string[]
  usageLimit?: number
  usages?: number
  startsAt?: Date
  endsAt?: Date
  metadata?: Record<string, unknown>
}

export interface Address {
  line1?: string
  line2?: string
  city?: string
  state?: string
  postalCode?: string
  country: string
}

export interface CheckoutPayload {
  userId: string
  items: CheckoutItemInput[]
  currency: string
  discountCode?: string
  shippingOption: 'standard' | 'express'
  shippingAddress?: Address
  billingAddress?: Address
  metadata?: Record<string, unknown>
  clientReferenceId?: string
  notes?: string
}

export interface PricingBreakdown {
  subtotal: Money
  discount: Money
  tax: Money
  shipping: Money
  total: Money
}

export interface OrderRecord extends PricingBreakdown {
  id: string
  userId: string
  promoCode?: string
  shippingOption: 'standard' | 'express'
  shippingAddress?: Address
  billingAddress?: Address
  metadata?: Record<string, unknown>
  createdAt: Date
  items: Array<{
    sku: string
    title: string
    quantity: number
    unitPriceCents: number
    totalPriceCents: number
    currency: string
  }>
}

export interface TransactionContext {
  client: PoolClient
}
