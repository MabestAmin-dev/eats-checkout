import path from 'path'
import { Pact } from '@pact-foundation/pact'
import fetch from 'node-fetch'

test('consumer-contract', async () => {
  const provider = new Pact({
    consumer: 'EatsClient',
    provider: 'CheckoutService',
    dir: path.resolve(process.cwd(), 'pacts'),
    logLevel: 'warn'
  })
  await provider.setup()
  provider.addInteraction({
    state: 'can checkout',
    uponReceiving: 'a valid checkout request',
    withRequest: {
      method: 'POST',
      path: '/checkout',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'abc' },
      body: { userId: 'u1', items: [{ sku: 's1', qty: 1, price: 10 }], currency: 'EUR' }
    },
    willRespondWith: { status: 200, body: { orderId: like('id'), total: 10, currency: 'EUR' } }
  } as any)
  await provider.verify()
  await provider.finalize()
})