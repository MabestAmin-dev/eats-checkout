import type { PoolClient } from 'pg'
import type { Address } from '../types.js'

export class TaxService {
  constructor(
    private readonly client: PoolClient,
    private readonly defaultRegion: string,
    private readonly defaultRate: number,
  ) {}

  async upsert(region: string, rate: number): Promise<void> {
    await this.client.query(
      `INSERT INTO tax_zones(region, rate, updated_at)
       VALUES ($1,$2,NOW())
       ON CONFLICT (region)
       DO UPDATE SET rate = EXCLUDED.rate, updated_at = NOW()`,
      [region, rate],
    )
  }

  async resolveRate(address?: Address): Promise<number> {
    if (!address) {
      return this.defaultRate
    }
    const candidates = [] as string[]
    const country = address.country?.toLowerCase()
    const state = address.state?.toLowerCase()
    if (country && state) {
      candidates.push(`${country}-${state}`)
    }
    if (country) {
      candidates.push(country)
    }
    candidates.push(this.defaultRegion)

    for (const region of candidates) {
      const res = await this.client.query('SELECT rate FROM tax_zones WHERE region = $1', [region])
      if (res.rowCount > 0) {
        return Number(res.rows[0].rate)
      }
    }
    return this.defaultRate
  }
}
