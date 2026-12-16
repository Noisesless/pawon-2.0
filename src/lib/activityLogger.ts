import { desc, lt, sql } from 'drizzle-orm'
import { db } from '@/db'
import { activityLogs } from '@/db/schema'

export type ActivityActorRole = 'admin' | 'vendor' | 'courier' | 'buyer' | 'system'
export type ActivityStatus = 'success' | 'failed' | 'blocked'

export interface ActivityLogInput {
  actorRole: ActivityActorRole
  actorId?: string | number | null
  actorName?: string | null
  action: string
  entityType?: string | null
  entityId?: string | number | null
  summary?: string | null
  metadata?: Record<string, unknown> | null
  status?: ActivityStatus
  ipAddress?: string | null
  userAgent?: string | null
}

const SENSITIVE_KEY_RE = /(?:^pin$|adminpin|token|secret|password|payload|signature|apikey)/i

export function sanitizeActivityMetadata(
  raw?: Record<string, unknown> | null
): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object') return null
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(raw)) {
    if (SENSITIVE_KEY_RE.test(k)) {
      out[k] = '[REDACTED]'
    } else if (typeof v === 'string') {
      out[k] = v.slice(0, 240)
    } else if (typeof v === 'number' || typeof v === 'boolean' || v === null) {
      out[k] = v
    } else {
      out[k] = String(v).slice(0, 240)
    }
  }
  return out
}

async function resolveRequestMeta(
  ipOverride?: string | null,
  uaOverride?: string | null
): Promise<{ ipAddress: string; userAgent: string }> {
  let ipAddress = ipOverride || ''
  let userAgent = uaOverride || ''
  if (!ipAddress || !userAgent) {
    try {
      const { headers } = await import('next/headers')
      const h = await headers()
      if (!ipAddress) {
        const fwd = h.get('x-forwarded-for')
        ipAddress = (fwd ? fwd.split(',')[0]?.trim() : '') || h.get('x-real-ip') || 'unknown'
      }
      if (!userAgent) {
        userAgent = h.get('user-agent') || 'unknown'
      }
    } catch {
      if (!ipAddress) ipAddress = 'system'
      if (!userAgent) userAgent = 'worker'
    }
  }
  return {
    ipAddress: String(ipAddress).slice(0, 64),
    userAgent: String(userAgent).slice(0, 255),
  }
}

/**
 * Mencatat log aktivitas operasional & keamanan (fail-safe & non-blocking).
 */
export async function logActivity(input: ActivityLogInput): Promise<void> {
  try {
    const reqMeta = await resolveRequestMeta(input.ipAddress, input.userAgent)
    const cleanMetadata = sanitizeActivityMetadata(input.metadata)

    await db.insert(activityLogs).values({
      actorRole: input.actorRole,
      actorId: input.actorId != null ? String(input.actorId).slice(0, 64) : null,
      actorName: input.actorName ? String(input.actorName).slice(0, 191) : null,
      action: String(input.action).slice(0, 64),
      entityType: input.entityType ? String(input.entityType).slice(0, 32) : null,
      entityId: input.entityId != null ? String(input.entityId).slice(0, 64) : null,
      summary: input.summary ? String(input.summary).slice(0, 255) : null,
      metadata: cleanMetadata ? JSON.stringify(cleanMetadata) : null,
      ipAddress: reqMeta.ipAddress,
      userAgent: reqMeta.userAgent,
      status: input.status || 'success',
      createdAt: new Date(),
    })
  } catch {
    // Jangan pernah menggagalkan transaksi utama jika audit log gagal (atau saat unit test tanpa DB)
  }
}

export async function fetchRecentActivityLogs(params?: {
  page?: number
  pageSize?: number
  search?: string
}) {
  const pageSize = Math.min(50, Math.max(5, Number(params?.pageSize || 20)))
  const page = Math.max(1, Number(params?.page || 1))
  const q = (params?.search || '').trim().toLowerCase()

  const whereClause = q
    ? sql`(LOWER(${activityLogs.action}) LIKE ${`%${q}%`} OR LOWER(COALESCE(${activityLogs.summary}, '')) LIKE ${`%${q}%`} OR LOWER(COALESCE(${activityLogs.actorName}, '')) LIKE ${`%${q}%`} OR COALESCE(${activityLogs.ipAddress}, '') LIKE ${`%${q}%`} OR COALESCE(${activityLogs.entityId}, '') LIKE ${`%${q}%`})`
    : undefined

  const rows = whereClause
    ? await db
        .select()
        .from(activityLogs)
        .where(whereClause)
        .orderBy(desc(activityLogs.id))
        .limit(pageSize)
        .offset((page - 1) * pageSize)
    : await db
        .select()
        .from(activityLogs)
        .orderBy(desc(activityLogs.id))
        .limit(pageSize)
        .offset((page - 1) * pageSize)

  return rows.map((r) => ({
    id: r.id,
    actorRole: r.actorRole,
    actorId: r.actorId,
    actorName: r.actorName,
    action: r.action,
    entityType: r.entityType,
    entityId: r.entityId,
    summary: r.summary,
    ipAddress: r.ipAddress,
    userAgent: r.userAgent,
    status: r.status,
    createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
  }))
}

export async function pruneOldActivityLogs(retentionDays = 90): Promise<number> {
  try {
    const cutoff = new Date(Date.now() - Math.max(7, retentionDays) * 86400000)
    const res: any = await db.delete(activityLogs).where(lt(activityLogs.createdAt, cutoff))
    return Number(res?.affectedRows ?? res?.[0]?.affectedRows ?? 0)
  } catch {
    return 0
  }
}
