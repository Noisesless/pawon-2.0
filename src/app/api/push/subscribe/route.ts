import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { and, eq } from 'drizzle-orm'
import { db } from '@/db'
import { orders, pushSubscriptions } from '@/db/schema'
import { verifyPortalSessionToken } from '@/lib/actionToken'
import {
  type PushRole,
  getPublicVapidKey,
  hashPushEndpoint,
  isValidPushEndpoint,
} from '@/lib/webPush'

export const dynamic = 'force-dynamic'

const VALID_ROLES = new Set<PushRole>(['admin', 'vendor', 'courier', 'buyer'])

async function authorizePushSubject(params: {
  role: PushRole
  subjectId: string
  sessionToken?: string | null
}): Promise<boolean> {
  const cleanSubject = params.subjectId.trim().replace(/^drafts\./, '')
  if (!cleanSubject) return false

  if (params.role === 'admin') {
    if (
      params.sessionToken &&
      verifyPortalSessionToken(params.sessionToken, 'admin', 'admin-root')
    ) {
      return true
    }
    const cookieToken = (await cookies()).get('pawon_admin_session')?.value || ''
    if (!cookieToken) return false
    return verifyPortalSessionToken(cookieToken, 'admin', 'admin-root')
  }
  if (params.role === 'vendor' || params.role === 'courier') {
    if (!params.sessionToken) return false
    return verifyPortalSessionToken(params.sessionToken, params.role, cleanSubject)
  }

  // Buyer: izinkan bila token sesi pembeli valid ATAU nomor order terdaftar di DB
  if (
    params.sessionToken &&
    verifyPortalSessionToken(params.sessionToken, 'buyer', cleanSubject)
  ) {
    return true
  }
  if (/^ORD-[A-Z0-9]+$/i.test(cleanSubject)) {
    const [row] = await db
      .select({ id: orders.id })
      .from(orders)
      .where(eq(orders.orderNumber, cleanSubject.toUpperCase()))
      .limit(1)
    return Boolean(row)
  }
  return false
}

export async function GET() {
  const publicKey = getPublicVapidKey()
  return NextResponse.json({
    configured: Boolean(publicKey),
    publicKey,
  })
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as {
      role?: string
      subjectId?: string
      sessionToken?: string
      subscription?: {
        endpoint?: string
        keys?: { p256dh?: string; auth?: string }
      }
    } | null

    const role = String(body?.role || '') as PushRole
    if (!VALID_ROLES.has(role)) {
      return NextResponse.json({ ok: false, error: 'Peran tidak valid.' }, { status: 400 })
    }

    const rawSubject = role === 'admin' ? 'admin' : String(body?.subjectId || '').trim()
    const cleanSubject =
      role === 'buyer' && /^ORD-/i.test(rawSubject)
        ? rawSubject.toUpperCase()
        : rawSubject.replace(/^drafts\./, '')

    const allowed = await authorizePushSubject({
      role,
      subjectId: cleanSubject,
      sessionToken: body?.sessionToken,
    })
    if (!allowed) {
      return NextResponse.json({ ok: false, error: 'Sesi tidak valid.' }, { status: 401 })
    }

    const endpoint = String(body?.subscription?.endpoint || '').trim()
    const p256dh = String(body?.subscription?.keys?.p256dh || '').trim()
    const auth = String(body?.subscription?.keys?.auth || '').trim()
    if (!isValidPushEndpoint(endpoint) || !p256dh || !auth || p256dh.length > 255 || auth.length > 255) {
      return NextResponse.json(
        { ok: false, error: 'Data subscription notifikasi tidak valid.' },
        { status: 400 }
      )
    }

    const endpointHash = hashPushEndpoint(endpoint)
    const now = new Date()
    const userAgent = (request.headers.get('user-agent') || '').slice(0, 255) || null

    const [existing] = await db
      .select({ id: pushSubscriptions.id })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.endpointHash, endpointHash))
      .limit(1)

    if (existing) {
      await db
        .update(pushSubscriptions)
        .set({
          role,
          subjectId: cleanSubject,
          endpoint,
          p256dh,
          auth,
          userAgent,
          updatedAt: now,
        })
        .where(eq(pushSubscriptions.id, existing.id))
    } else {
      await db.insert(pushSubscriptions).values({
        role,
        subjectId: cleanSubject,
        endpoint,
        endpointHash,
        p256dh,
        auth,
        userAgent,
        createdAt: now,
        updatedAt: now,
      })
    }

    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[PushSubscribe POST] error:', err)
    return NextResponse.json({ ok: false, error: 'Gagal menyimpan notifikasi.' }, { status: 500 })
  }
}

export async function DELETE(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as {
      role?: string
      subjectId?: string
      sessionToken?: string
      endpoint?: string
    } | null

    const role = String(body?.role || '') as PushRole
    if (!VALID_ROLES.has(role)) {
      return NextResponse.json({ ok: false, error: 'Peran tidak valid.' }, { status: 400 })
    }
    const rawSubject = role === 'admin' ? 'admin' : String(body?.subjectId || '').trim()
    const cleanSubject =
      role === 'buyer' && /^ORD-/i.test(rawSubject)
        ? rawSubject.toUpperCase()
        : rawSubject.replace(/^drafts\./, '')

    const allowed = await authorizePushSubject({
      role,
      subjectId: cleanSubject,
      sessionToken: body?.sessionToken,
    })
    if (!allowed) {
      return NextResponse.json({ ok: false, error: 'Sesi tidak valid.' }, { status: 401 })
    }

    const endpoint = String(body?.endpoint || '').trim()
    if (!isValidPushEndpoint(endpoint)) {
      return NextResponse.json({ ok: false, error: 'Endpoint tidak valid.' }, { status: 400 })
    }

    await db
      .delete(pushSubscriptions)
      .where(
        and(
          eq(pushSubscriptions.endpointHash, hashPushEndpoint(endpoint)),
          eq(pushSubscriptions.role, role),
          eq(pushSubscriptions.subjectId, cleanSubject)
        )
      )

    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[PushSubscribe DELETE] error:', err)
    return NextResponse.json({ ok: false, error: 'Gagal menghapus notifikasi.' }, { status: 500 })
  }
}
