import type { PoolClient } from 'pg'
import type { Promotion } from '../types.js'

export class PromotionService {
  constructor(private readonly client: PoolClient) {}

  async upsertPromotion(promo: Promotion): Promise<void> {
    await this.client.query(
      `INSERT INTO promotions(code, description, percentage_off, amount_off_cents, applies_to_skus, usage_limit, usages, starts_at, ends_at, metadata)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (code)
       DO UPDATE SET description = EXCLUDED.description,
                     percentage_off = EXCLUDED.percentage_off,
                     amount_off_cents = EXCLUDED.amount_off_cents,
                     applies_to_skus = EXCLUDED.applies_to_skus,
                     usage_limit = EXCLUDED.usage_limit,
                     starts_at = EXCLUDED.starts_at,
                     ends_at = EXCLUDED.ends_at,
                     metadata = EXCLUDED.metadata`,
      [
        promo.code,
        promo.description ?? null,
        promo.percentageOff ?? null,
        promo.amountOffCents ?? null,
        promo.appliesToSkus ?? null,
        promo.usageLimit ?? null,
        promo.usages ?? 0,
        promo.startsAt ?? null,
        promo.endsAt ?? null,
        JSON.stringify(promo.metadata ?? {}),
      ],
    )
  }

  async findActive(code: string, now: Date): Promise<Promotion | null> {
    const res = await this.client.query(
      `SELECT code, description, percentage_off, amount_off_cents, applies_to_skus, usage_limit, usages, starts_at, ends_at, metadata
       FROM promotions
       WHERE code = $1`,
      [code],
    )
    if (res.rowCount === 0) return null
    const row = res.rows[0]
    const startsAt = row.starts_at ? new Date(row.starts_at) : undefined
    const endsAt = row.ends_at ? new Date(row.ends_at) : undefined
    if (startsAt && now < startsAt) return null
    if (endsAt && now > endsAt) return null
    if (row.usage_limit != null && row.usages >= row.usage_limit) return null
    return {
      code: row.code,
      description: row.description ?? undefined,
      percentageOff: row.percentage_off != null ? Number(row.percentage_off) : undefined,
      amountOffCents: row.amount_off_cents != null ? Number(row.amount_off_cents) : undefined,
      appliesToSkus: row.applies_to_skus ?? undefined,
      usageLimit: row.usage_limit ?? undefined,
      usages: row.usages ?? undefined,
      startsAt,
      endsAt,
      metadata: row.metadata ?? undefined,
    }
  }

  async incrementUsage(code: string): Promise<void> {
    await this.client.query('UPDATE promotions SET usages = usages + 1 WHERE code = $1', [code])
  }
}
