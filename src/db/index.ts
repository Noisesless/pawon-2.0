import { drizzle } from 'drizzle-orm/mysql2'
import mysql from 'mysql2/promise'
import * as schema from './schema'

/**
 * Zona waktu tunggal untuk seluruh lapisan basis data: **UTC wall-clock**.
 *
 * Kolom `datetime` MariaDB tidak menyimpan zona waktu. Mapper `datetime`
 * drizzle-orm selalu mengonversi `Date` → `toISOString()` (UTC wall-clock),
 * sehingga agar konsisten, parameter raw SQL (`${new Date()}`) juga harus
 * diformat dalam UTC — mysql2 mengonversi Date menurut opsi `timezone` di
 * sini, maka disetel `'Z'` (UTC). Nilai yang dibaca drizzle juga dianggap
 * UTC (`mapFromDriverValue` menambah "Z"), jadi seluruh siklus tulis/baca
 * berada dalam satu zona. Konversi ke WIB hanya terjadi di lapisan tampilan
 * (`formatWibDateTime`) dan batas periode yang dikonversi eksplisit.
 *
 * Nilai harus berupa offset numerik — mysql2 hanya menerima `local`, `Z`, atau
 * `[+-]HH:MM`; string zona seperti `Asia/Jakarta` ditolak lalu mundur ke UTC.
 */
export const DB_TIMEZONE = 'Z'

/**
 * Pool koneksi MySQL/MariaDB untuk seluruh aplikasi (Next.js + worker instrumentation).
 * Konfigurasi via env: DATABASE_URL (mysql://user:pass@host:port/db) atau DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME.
 */
function createPool() {
  const base = {
    waitForConnections: true,
    connectionLimit: 10,
    maxIdle: 4,
    // MariaDB VPS memakai wait_timeout=60s; lepas koneksi idle di 30s sebelum diputus server
    idleTimeout: 30000,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10000,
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

export { isTransientDbError, withDbRetry } from '@/lib/dbRetry'

export const db = drizzle(createPool(), { schema, mode: 'default' })

export { schema }