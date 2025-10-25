import { z } from 'zod'

export const AddressSchema = z.object({
  line1: z.string().min(1).optional(),
  line2: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  postalCode: z.string().optional(),
  country: z.string().min(2),
})

export const CheckoutItemSchema = z.object({
  sku: z.string().min(1),
  qty: z.number().int().positive().max(99),
})

export const CheckoutSchema = z.object({
  userId: z.string().min(1),
  items: z.array(CheckoutItemSchema).min(1),
  currency: z.string().default('EUR'),
  discountCode: z.string().optional(),
  shippingOption: z.enum(['standard', 'express']).default('standard'),
  shippingAddress: AddressSchema.optional(),
  billingAddress: AddressSchema.optional(),
  metadata: z.record(z.any()).optional(),
  clientReferenceId: z.string().max(64).optional(),
  notes: z.string().max(500).optional(),
})

export const CatalogItemSchema = z.object({
  sku: z.string().min(1),
  title: z.string().min(1),
  priceCents: z.number().int().nonnegative(),
  currency: z.string().default('EUR'),
  inventory: z.number().int().nonnegative(),
  attributes: z.record(z.any()).optional(),
})

export const PromotionSchema = z.object({
  code: z.string().toUpperCase(),
  description: z.string().optional(),
  percentageOff: z.number().min(0).max(1).optional(),
  amountOffCents: z.number().int().nonnegative().optional(),
  appliesToSkus: z.array(z.string()).optional(),
  usageLimit: z.number().int().positive().optional(),
  startsAt: z.coerce.date().optional(),
  endsAt: z.coerce.date().optional(),
  metadata: z.record(z.any()).optional(),
})

export const RateSchema = z.object({
  currency: z.string().min(3).max(3).toUpperCase(),
  rate: z.number().positive(),
})

export const TaxSchema = z.object({
  region: z.string().min(2).toLowerCase(),
  rate: z.number().min(0).max(1),
})
