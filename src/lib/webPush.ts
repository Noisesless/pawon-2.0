import crypto from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { db } from '@/db'
import { pushSubscriptions } from '@/db/schema'

export type PushRole = 'admin' | 'vendor' | 'courier' | 'buyer'

export interface PushNotificationPayload {
  title: string
  body: string
  url?: string
  tag?: string
}

let vapidConfigured = false

export function hashPushEndpoint(endpoint: string): string {
  return crypto.createHash('sha256').update(endpoint).digest('hex')
}

export function isValidPushEndpoint(endpoint: string): boolean {
  if (!endpoint || endpoint.length > 512) return false
  try {
    const parsed = new URL(endpoint)
    return parsed.protocol === 'https:' && Boolean(parsed.hostname)
  } catch {
    return false
  }
}

export function getPublicVapidKey(): string | null {
  const key = (process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || '').trim()
  const priv = (process.env.VAPID_PRIVATE_KEY || '').trim()
  if (!key || !priv) return null
  return key
}

export function isWebPushConfigured(): boolean {
  return Boolean(getPublicVapidKey())
}

async function getWebPushClient() {
  const publicKey = (process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || '').trim()
  const privateKey = (process.env.VAPID_PRIVATE_KEY || '').trim()
  if (!publicKey || !privateKey) return null

  // web-push v4 ESM/Turbopack exports named functions directly (no .default);
  // keep .default fallback for CJS interop compatibility.
  const mod = await import('web-push')
  const candidate = (mod as unknown as { default?: typeof mod }).default
  const webpush =
    typeof candidate?.setVapidDetails === 'function' ? candidate : mod
  if (typeof webpush?.setVapidDetails !== 'function') {
    throw new Error('web-push module missing setVapidDetails export')
  }
  if (!vapidConfigured) {
    const subject =
      (process.env.VAPID_SUBJECT || '').trim() || 'mailto:admin@pawon.pondokrejo.id'
    webpush.setVapidDetails(subject, publicKey, privateKey)
    vapidConfigured = true
  }
  return webpush
}

/**
 * Mengirim Web Push PWA non-blocking (fail-safe: tidak pernah melempar error
 * yang mengganggu transaksi utama, dan otomatis membersihkan endpoint 404/410).
 */
export async function sendWebPushToTarget(params: {
  role: PushRole
  subjectId?: string | null
  payload: PushNotificationPayload
}): Promise<{ sent: number; failed: number; skipped?: boolean }> {
  try {
    const webpush = await getWebPushClient()
    if (!webpush) {
      return { sent: 0, failed: 0, skipped: true }
    }

    const whereClause = params.subjectId
      ? and(
          eq(pushSubscriptions.role, params.role),
          eq(pushSubscriptions.subjectId, String(params.subjectId))
        )
      : eq(pushSubscriptions.role, params.role)

    const subs = await db.select().from(pushSubscriptions).where(whereClause)
    if (subs.length === 0) {
      return { sent: 0, failed: 0 }
    }

    const serialized = JSON.stringify({
      title: params.payload.title,
      body: params.payload.body,
      url: params.payload.url || '/',
      tag: params.payload.tag || 'pawon-order',
    })

    let sent = 0
    let failed = 0

    await Promise.allSettled(
      subs.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            serialized,
            { TTL: 3600, urgency: 'high' }
          )
          sent++
        } catch (err: unknown) {
          failed++
          const statusCode = Number(
            (err as { statusCode?: number })?.statusCode ?? 0
          )
          if (statusCode === 404 || statusCode === 410) {
            await db
              .delete(pushSubscriptions)
              .where(eq(pushSubscriptions.id, sub.id))
              .catch(() => {})
          }
        }
      })
    )

    return { sent, failed }
  } catch (err) {
    console.warn('[WebPush] skip send due to error:', (err as Error)?.message || err)
    return { sent: 0, failed: 0 }
  }
}

export async function sendAdminWebPush(
  payload: PushNotificationPayload
): Promise<void> {
  await sendWebPushToTarget({
    role: 'admin',
    subjectId: 'admin',
    payload,
  }).catch(() => {})
}

export async function sendWebPushToVendors(params: {
  vendorIds: Array<string | number | null | undefined>
  payload: PushNotificationPayload
}): Promise<void> {
  const unique = Array.from(
    new Set(
      params.vendorIds
        .map((id) => String(id ?? '').replace(/^drafts\./, '').trim())
        .filter(Boolean)
    )
  )
  await Promise.allSettled(
    unique.map((vendorId) =>
      sendWebPushToTarget({
        role: 'vendor',
        subjectId: vendorId,
        payload: params.payload,
      })
    )
  )
}
