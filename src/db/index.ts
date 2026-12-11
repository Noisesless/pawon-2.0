import { drizzle } from 'drizzle-orm/mysql2'
import mysql from 'mysql2/promise'
import * as schema from './schema'

/**
 * Pool koneksi MySQL/MariaDB untuk seluruh aplikasi (Next.js + worker instrumentation).
 * Konfigurasi via env: DATABASE_URL (mysql://user:pass@host:port/db) atau DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME.
 */
function createPool() {
  if (process.env.DATABASE_URL) {
    return mysql.createPool(process.env.DATABASE_URL)
  }
  return mysql.createPool({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'pawon',
    waitForConnections: true,
    connectionLimit: 10,
    charset: 'utf8mb4',
  })
}

export const db = drizzle(createPool(), { schema, mode: 'default' })

export { schema }