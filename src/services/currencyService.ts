import type { PoolClient } from 'pg'

export class CurrencyService {
  constructor(private readonly client: PoolClient, private readonly baseCurrency: string) {}

  async upsertRate(currency: string, rate: number): Promise<void> {
    await this.client.query(
      `INSERT INTO currency_rates(base_currency, currency, rate, updated_at)
       VALUES ($1,$2,$3,NOW())
       ON CONFLICT (base_currency, currency)
       DO UPDATE SET rate = EXCLUDED.rate, updated_at = NOW()`,
      [this.baseCurrency, currency, rate],
    )
  }

  async getRate(toCurrency: string): Promise<number> {
    if (toCurrency === this.baseCurrency) return 1
    const res = await this.client.query(
      `SELECT rate FROM currency_rates WHERE base_currency = $1 AND currency = $2`,
      [this.baseCurrency, toCurrency],
    )
    if (res.rowCount === 0) {
      throw new Error(`missing_rate:${toCurrency}`)
    }
    return Number(res.rows[0].rate)
  }

  convert(amountCents: number, fromCurrency: string, toCurrency: string, rates: Map<string, number>): number {
    if (fromCurrency === toCurrency) return amountCents
    if (fromCurrency !== this.baseCurrency) {
      const toBase = rates.get(fromCurrency)
      if (!toBase) throw new Error(`missing_rate:${fromCurrency}`)
      amountCents = Math.round(amountCents / toBase)
      fromCurrency = this.baseCurrency
    }
    if (toCurrency === this.baseCurrency) {
      return amountCents
    }
    const rate = rates.get(toCurrency)
    if (!rate) throw new Error(`missing_rate:${toCurrency}`)
    return Math.round(amountCents * rate)
  }

  async preloadRates(): Promise<Map<string, number>> {
    const res = await this.client.query(
      `SELECT currency, rate FROM currency_rates WHERE base_currency = $1`,
      [this.baseCurrency],
    )
    const map = new Map<string, number>()
    for (const row of res.rows) {
      map.set(row.currency, Number(row.rate))
    }
    map.set(this.baseCurrency, 1)
    return map
  }
}
