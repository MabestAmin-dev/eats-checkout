import type { PoolClient } from 'pg'
import type { CatalogItem, CheckoutItemInput } from '../types.js'

export class CatalogService {
  constructor(private readonly client: PoolClient) {}

  async upsertItem(item: CatalogItem): Promise<void> {
    await this.client.query(
      `INSERT INTO catalog_items(sku, title, price_cents, currency, inventory, attributes, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,NOW())
       ON CONFLICT (sku)
       DO UPDATE SET title = EXCLUDED.title,
                     price_cents = EXCLUDED.price_cents,
                     currency = EXCLUDED.currency,
                     inventory = EXCLUDED.inventory,
                     attributes = EXCLUDED.attributes,
                     updated_at = NOW()`,
      [
        item.sku,
        item.title,
        item.priceCents,
        item.currency,
        item.inventory,
        JSON.stringify(item.attributes ?? {}),
      ],
    )
  }

  async getItemsForCheckout(inputs: CheckoutItemInput[]): Promise<Map<string, CatalogItem>> {
    const skus = [...new Set(inputs.map((i) => i.sku))]
    if (skus.length === 0) {
      return new Map()
    }
    const placeholders = skus.map((_, idx) => `$${idx + 1}`).join(',')
    const result = await this.client.query(
      `SELECT sku, title, price_cents, currency, inventory, attributes
       FROM catalog_items
       WHERE sku IN (${placeholders})
       FOR UPDATE`,
      skus,
    )
    const map = new Map<string, CatalogItem>()
    for (const row of result.rows) {
      map.set(row.sku, {
        sku: row.sku,
        title: row.title,
        priceCents: Number(row.price_cents),
        currency: row.currency,
        inventory: Number(row.inventory),
        attributes: row.attributes ?? {},
      })
    }
    return map
  }

  async decrementInventory(items: Array<{ sku: string; qty: number }>): Promise<void> {
    for (const item of items) {
      const res = await this.client.query(
        `UPDATE catalog_items
         SET inventory = inventory - $2,
             updated_at = NOW()
         WHERE sku = $1 AND inventory >= $2`,
        [item.sku, item.qty],
      )
      if (res.rowCount === 0) {
        throw new Error(`inventory_shortage:${item.sku}`)
      }
    }
  }
}
