import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  sendAdminLogNotification,
  sendWhatsAppNotification,
  resolveAdminAlertPhone,
  __resetWhatsAppStateForTesting,
} from '@/lib/whatsapp'
import {
  checkPublicRegistrationGuard,
  __resetRegistrationGuardForTesting,
} from '@/lib/registrationGuard'

// Token gateway dibaca dari DB lebih dulu. Tanpa mock ini, tes ikut bergantung
// pada isi `app_settings` di DB lokal dan gagal begitu token benar-benar
// terisi — padahal yang diuji justru kondisi "tidak ada token sama sekali".
vi.mock('@/db/orderRepository', () => ({
  getFonnteSettings: vi.fn(async () => ({ token: null })),
}))

describe('sendAdminLogNotification (pengetatan kuota WA admin)', () => {
  beforeEach(() => {
    __resetWhatsAppStateForTesting()
    vi.restoreAllMocks()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    delete process.env.FONNTE_TOKEN
    delete process.env.FONNTE_API_TOKEN
  })

  it('melewati kirim (skip) saat toggle log admin OFF', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    process.env.FONNTE_TOKEN = 'dummy-token'

    const res = await sendAdminLogNotification('+62895325586281', 'LOG INFO', false)

    expect(res).toEqual({ success: true, skipped: true })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('tetap mengirim saat toggle log admin ON', async () => {
    const sent: Array<{ target: string; message: string }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        const params = init.body as URLSearchParams
        sent.push({ target: params.get('target') || '', message: params.get('message') || '' })
        return { ok: true, json: async () => ({ status: true, id: ['1'] }) } as any
      })
    )
    process.env.FONNTE_TOKEN = 'dummy-token'

    const res = await sendAdminLogNotification('+62895325586281', 'LOG INFO AKTIF', true)

    expect(res.success).toBe(true)
    expect(sent).toHaveLength(1)
    expect(sent[0].message).toBe('LOG INFO AKTIF')
    expect(sent[0].target).toContain('895325586281')
  })

  it('gagal rapi tanpa memicu fetch saat token tidak dikonfigurasi', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    delete process.env.FONNTE_TOKEN
    delete process.env.FONNTE_API_TOKEN

    const res = await sendAdminLogNotification('+62895325586281', 'LOG INFO', true)

    expect(res).toEqual({ success: false, error: 'API Token tidak dikonfigurasi.' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('resolveAdminAlertPhone mengutamakan adminPhone2 dan fallback ke adminPhone', () => {
    expect(
      resolveAdminAlertPhone({ adminPhone: '+62895325586281', adminPhone2: '+6287742203602' })
    ).toBe('+6287742203602')
    expect(
      resolveAdminAlertPhone({ adminPhone: '+62895325586281', adminPhone2: '   ' })
    ).toBe('+62895325586281')
    expect(resolveAdminAlertPhone({ adminPhone: '', adminPhone2: null })).toBe('+62895325586281')
  })

  it('mengembalikan error timeout Fonnte tanpa membekukan antrean pesan berikutnya', async () => {
    process.env.FONNTE_TOKEN = 'dummy-token'
    let callIdx = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        callIdx++
        if (callIdx === 1) {
          const err = new Error('aborted')
          err.name = 'AbortError'
          throw err
        }
        return { ok: true, json: async () => ({ status: true, id: ['2'] }) } as any
      })
    )

    const first = await sendWhatsAppNotification('+6287742203602', 'ALERT 1')
    expect(first).toEqual({ success: false, error: 'Timeout menghubungi server Fonnte.' })

    const second = await sendWhatsAppNotification('+6287742203602', 'ALERT 2')
    expect(second.success).toBe(true)
    expect(callIdx).toBe(2)
  })

  it('checkPublicRegistrationGuard menolak nomor tidak valid, double-submit 5 menit, dan burst spam', () => {
    __resetRegistrationGuardForTesting()
    const t0 = 1_000_000
    expect(checkPublicRegistrationGuard('vendor', '123', t0).ok).toBe(false)
    expect(checkPublicRegistrationGuard('vendor', '081234567890', t0).ok).toBe(true)
    expect(checkPublicRegistrationGuard('vendor', '6281234567890', t0 + 1000).ok).toBe(false)
    expect(checkPublicRegistrationGuard('vendor', '081234567890', t0 + 5 * 60 * 1000 + 1).ok).toBe(true)

    __resetRegistrationGuardForTesting()
    for (let i = 0; i < 15; i++) {
      const phone = `08120000${String(i).padStart(4, '0')}`
      expect(checkPublicRegistrationGuard('courier', phone, t0 + i).ok).toBe(true)
    }
    expect(checkPublicRegistrationGuard('courier', '081299999999', t0 + 100).ok).toBe(false)
  })
})