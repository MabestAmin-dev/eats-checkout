import process from 'node:process'
import type { Server } from 'http'
import { loadConfig } from './config.js'
import { createPool } from './db.js'
import { runMigrations } from './db/migrations.js'
import { setupMetrics } from './lib/metrics.js'
import { createLogger, type Logger } from './lib/logger.js'
import { CheckoutService } from './services/checkoutService.js'
import { createApp } from './app.js'

export interface ServerContext {
  port: number
  server: Server
  logger: Logger
  app: ReturnType<typeof createApp>
}

export async function createServer(): Promise<ServerContext> {
  const config = loadConfig()
  const logger = createLogger()
  const pool = createPool({ connectionString: config.databaseUrl })
  await runMigrations(pool)
  logger.info('migrations applied')

  const metrics = setupMetrics()
  const checkoutService = new CheckoutService(pool, config, metrics.checkout, logger)
  const app = createApp({ checkoutService, metrics, config, pool, logger })

  const server = await new Promise<Server>((resolve, reject) => {
    const httpServer = app.listen(config.port, () => resolve(httpServer))
    httpServer.on('error', reject)
  })

  const shutdown = async () => {
    logger.info('shutdown signal received')
    await new Promise<void>((resolve) => server.close(() => resolve()))
    await pool.end()
    logger.info('resources closed')
  }

  process.once('SIGTERM', shutdown)
  process.once('SIGINT', shutdown)

  return { port: config.port, server, logger, app }
}
