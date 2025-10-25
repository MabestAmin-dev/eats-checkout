import { Pool } from 'pg'
import type { PoolConfig } from 'pg'

export type Database = Pool

export function createPool(config: PoolConfig): Pool {
  return new Pool(config)
}
