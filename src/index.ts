import 'dotenv/config'
import express from 'express'
import { Pool } from 'pg'
import { v4 as uuidv4 } from 'uuid'
import { z } from 'zod'
import './telemetry.js'

const app = express()
app.use(express.json())

const pool = new Pool({ connectionString: process.env.DATABASE_URL })

const CheckoutSchema = z.object({
  userId: z.string(),
  items: z.array(z.object({ sku: z.string(), qty: z.number().int().positive(), price: z.number().nonnegative() })),
  currency: z.string().default('EUR')
})

app.post('/checkout', async (req, res) => {
  const idempotencyKey = req.header('Idempotency-Key') || ''
  if (!idempotencyKey) return res.status(400).json({ error: 'Missing Idempotency-Key header' })

  const parse = CheckoutSchema.safeParse(req.body)
  if (!parse.success) return res.status(400).json({ error: parse.error.flatten() })

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    // Idempotency gate
    const lock = await client.query('INSERT INTO idempotency(key, created_at) VALUES ($1, NOW()) ON CONFLICT (key) DO NOTHING RETURNING key', [idempotencyKey])
    if (lock.rowCount === 0) {
      const prev = await client.query('SELECT response FROM responses WHERE key=$1', [idempotencyKey])
      if (prev.rowCount > 0) {
        return res.status(200).json(prev.rows[0].response)
      }
      return res.status(409).json({ error: 'In flight' })
    }

    const orderId = uuidv4()
    const total = parse.data.items.reduce((s, it) => s + it.qty * it.price, 0)
    await client.query('INSERT INTO orders(id, user_id, total, currency, created_at) VALUES ($1,$2,$3,$4,NOW())', [orderId, parse.data.userId, total, parse.data.currency])
    const response = { orderId, total, currency: parse.data.currency }
    await client.query('INSERT INTO responses(key, response) VALUES ($1, $2)', [idempotencyKey, response])
    await client.query('COMMIT')
    res.json(response)
  } catch (e) {
    await client.query('ROLLBACK')
    res.status(500).json({ error: String(e) })
  } finally {
    client.release()
  }
})

app.get('/health', (req, res) => res.json({ ok: true }))

const port = process.env.PORT || 3000
app.listen(port, async () => {
  const client = await pool.connect()
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS idempotency (
        key TEXT PRIMARY KEY,
        created_at TIMESTAMP NOT NULL
      );
      CREATE TABLE IF NOT EXISTS orders (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        total NUMERIC NOT NULL,
        currency TEXT NOT NULL,
        created_at TIMESTAMP NOT NULL
      );
      CREATE TABLE IF NOT EXISTS responses (
        key TEXT PRIMARY KEY,
        response JSONB NOT NULL
      );`)
  } finally {
    client.release()
  }
  console.log('checkout listening on', port)
})