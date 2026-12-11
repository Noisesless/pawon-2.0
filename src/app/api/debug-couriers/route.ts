import { NextResponse } from 'next/server'
import { db } from '@/db'
import { couriers } from '@/db/schema'

export async function GET(request: Request) {
  if (process.env.NODE_ENV === 'production') {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  const cronSecret = process.env.CRON_SECRET
  if (cronSecret) {
    const authHeader = request.headers.get('authorization')
    const url = new URL(request.url)
    const querySecret = url.searchParams.get('secret')
    if (authHeader !== `Bearer ${cronSecret}` && querySecret !== cronSecret) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
  }

  const rows = await db
    .select({
      id: couriers.id,
      name: couriers.name,
      phone: couriers.phone,
      isActive: couriers.isActive,
      status: couriers.status,
    })
    .from(couriers)

  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://pawon.pondokrejo.id'
  const debugLinks: Record<
    string,
    {
      phone: string | null
      isActive: boolean
      status: string
      adminClickLink_COD: string
    }
  > = {}

  for (const c of rows) {
    const safeName = encodeURIComponent(c.name)
    const safePhone = encodeURIComponent(c.phone || '')
    debugLinks[c.name] = {
      phone: c.phone,
      isActive: c.isActive,
      status: c.status,
      adminClickLink_COD: `${baseUrl}/order/TEST-123/action?role=admin&status=processing_cod&courierId=${c.id}&courierPhone=${safePhone}&label=Kirim+Tugas+ke+${safeName}`,
    }
  }

  return NextResponse.json({
    message: "Ini adalah daftar 100% akurat dari database yang terbaca oleh sistem saat ini.",
    totalCouriersFound: rows.length,
    couriers: debugLinks,
  })
}