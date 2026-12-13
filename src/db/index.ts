import { drizzle } from 'drizzle-orm/mysql2'
import mysql from 'mysql2/promise'
import * as schema from './schema'

/**
 * Zona waktu tunggal untuk seluruh lapisan basis data.
 *
 * Kolom `datetime` MariaDB tidak menyimpan zona waktu, jadi nilai yang masuk
 * bergantung pada zona lokal proses. Tanpa pemakuan ini, mesin dev (WIB) dan
 * VPS (UTC) menulis jam berbeda untuk Instant yang sama, dan data lama terbaca
 * bergeser 7 jam saat dipindah antar lingkungan.
 *
 * Nilai harus berupa offset numerik — mysql2 hanya menerima `local`, `Z`, atau
 * `[+-]HH:MM`; string zona seperti `Asia/Jakarta` ditolak lalu mundur ke UTC.
 */
export const DB_TIMEZONE = '+07:00'

/**
 * Pool koneksi MySQL/MariaDB untuk seluruh aplikasi (Next.js + worker instrumentation).
 * Konfigurasi via env: DATABASE_URL (mysql://user:pass@host:port/db) atau DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME.
 */
function createPool() {
  const base = {
    waitForConnections: true,
    connectionLimit: 10,
    charset: 'utf8mb4',
    timezone: DB_TIMEZONE,
  }
  if (process.env.DATABASE_URL) {
    return mysql.createPool({ ...base, uri: process.env.DATABASE_URL })
  }
  return mysql.createPool({
    ...base,
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'pawon',
  })
}

export const db = drizzle(createPool(), { schema, mode: 'default' })

export { schema }