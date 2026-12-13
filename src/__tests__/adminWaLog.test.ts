import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  sendAdminLogNotification,
  __resetWhatsAppStateForTesting,
} from '@/lib/whatsapp'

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
})