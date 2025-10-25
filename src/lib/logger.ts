import pino from 'pino'

export function createLogger() {
  return pino({
    level: process.env.LOG_LEVEL ?? 'info',
    transport: process.env.NODE_ENV === 'production' ? undefined : {
      target: 'pino-pretty',
      options: {
        translateTime: 'SYS:standard',
        singleLine: true,
        colorize: true,
      },
    },
  })
}

export type Logger = ReturnType<typeof createLogger>
