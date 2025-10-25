import 'dotenv/config'
import './telemetry.js'
import { createServer } from './server.js'

createServer()
  .then(({ port, logger }) => {
    logger.info({ port }, 'checkout service listening')
  })
  .catch((err) => {
    console.error('fatal: failed to bootstrap service', err)
    process.exitCode = 1
  })