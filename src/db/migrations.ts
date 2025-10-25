import { type Pool, type PoolClient } from 'pg'
import { sql } from '../sql.js'

async function ensureTable(client: PoolClient, statement: string) {
  await client.query(statement)
}

export async function runMigrations(pool: Pool): Promise<void> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')

    await ensureTable(client, sql`
      CREATE TABLE IF NOT EXISTS idempotency (
        key TEXT PRIMARY KEY,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `)

    await ensureTable(client, sql`
      CREATE TABLE IF NOT EXISTS orders (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        subtotal_cents INTEGER NOT NULL,
        discount_cents INTEGER NOT NULL DEFAULT 0,
        tax_cents INTEGER NOT NULL DEFAULT 0,
        shipping_cents INTEGER NOT NULL DEFAULT 0,
        total_cents INTEGER NOT NULL,
        currency TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'confirmed',
        promo_code TEXT,
        shipping_option TEXT NOT NULL DEFAULT 'standard',
        shipping_address JSONB,
        billing_address JSONB,
        metadata JSONB DEFAULT '{}'::JSONB,
        client_reference_id TEXT,
        notes TEXT,
        idempotency_key TEXT UNIQUE,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `)

    await ensureTable(client, sql`
      CREATE TABLE IF NOT EXISTS order_items (
        id SERIAL PRIMARY KEY,
        order_id TEXT REFERENCES orders(id) ON DELETE CASCADE,
        sku TEXT NOT NULL,
        title TEXT NOT NULL,
        quantity INTEGER NOT NULL,
        unit_price_cents INTEGER NOT NULL,
        total_price_cents INTEGER NOT NULL,
        currency TEXT NOT NULL,
        metadata JSONB DEFAULT '{}'::JSONB
      );
    `)

    await ensureTable(client, sql`
      CREATE TABLE IF NOT EXISTS responses (
        key TEXT PRIMARY KEY,
        response JSONB NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `)

    await ensureTable(client, sql`
      CREATE TABLE IF NOT EXISTS catalog_items (
        sku TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        price_cents INTEGER NOT NULL,
        currency TEXT NOT NULL DEFAULT 'EUR',
        inventory INTEGER NOT NULL,
        attributes JSONB DEFAULT '{}'::JSONB,
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `)

    await ensureTable(client, sql`
      CREATE TABLE IF NOT EXISTS promotions (
        code TEXT PRIMARY KEY,
        description TEXT,
        percentage_off NUMERIC,
        amount_off_cents INTEGER,
        applies_to_skus TEXT[] DEFAULT ARRAY[]::TEXT[],
        usage_limit INTEGER,
        usages INTEGER NOT NULL DEFAULT 0,
        starts_at TIMESTAMP,
        ends_at TIMESTAMP,
        metadata JSONB DEFAULT '{}'::JSONB
      );
    `)

    await ensureTable(client, sql`
      CREATE TABLE IF NOT EXISTS currency_rates (
        base_currency TEXT NOT NULL,
        currency TEXT NOT NULL,
        rate NUMERIC NOT NULL,
        updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
        PRIMARY KEY (base_currency, currency)
      );
    `)

    await ensureTable(client, sql`
      CREATE TABLE IF NOT EXISTS tax_zones (
        region TEXT PRIMARY KEY,
        rate NUMERIC NOT NULL,
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `)

    await ensureTable(client, sql`
      CREATE TABLE IF NOT EXISTS inventory_reservations (
        id SERIAL PRIMARY KEY,
        order_id TEXT NOT NULL,
        sku TEXT NOT NULL,
        quantity INTEGER NOT NULL,
        reserved_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `)

    await client.query(
      `INSERT INTO catalog_items (sku, title, price_cents, currency, inventory, attributes)
       VALUES
         ('combo-meal', 'Signature Combo Meal', 1599, 'EUR', 250, '{"category":"meals"}'),
         ('vegan-bowl', 'Vegan Buddha Bowl', 1299, 'EUR', 150, '{"category":"meals","tags":["vegan"]}'),
         ('cold-brew', 'Nitro Cold Brew', 425, 'EUR', 500, '{"category":"beverages"}')
       ON CONFLICT (sku) DO NOTHING`,
    )

    await client.query(
      `INSERT INTO promotions (code, description, percentage_off, usage_limit, metadata)
       VALUES
         ('WELCOME10', 'Welcome discount for first order', 0.10, 10, '{"tier":"gold"}')
       ON CONFLICT (code) DO NOTHING`,
    )

    await client.query(
      `INSERT INTO currency_rates (base_currency, currency, rate)
       VALUES
         ('EUR', 'USD', 1.08),
         ('EUR', 'GBP', 0.86)
       ON CONFLICT (base_currency, currency) DO NOTHING`,
    )

    await client.query(
      `INSERT INTO tax_zones (region, rate)
       VALUES
         ('eu-nl', 0.21),
         ('us-ca', 0.0825)
       ON CONFLICT (region) DO NOTHING`,
    )

    await client.query('COMMIT')
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  } finally {
    client.release()
  }
}
