'use client'

import React, { useState, useMemo } from 'react'
import {
  Save,
  QrCode,
  CheckCircle,
  AlertTriangle,
  Upload,
  Loader2,
  Settings,
  RotateCcw,
  Clock,
  MessageCircle,
  Shield,
} from 'lucide-react'
import {
  saveAppSettings,
  fetchFonnteSettingsAction,
  saveFonnteSettingsAction,
  fetchActivityLogsAction,
} from '@/app/actions/admin'
import {
  parseQRIS,
  DEFAULT_PAWON_STATIC_QRIS,
} from '@/lib/qrisEngine'
import DynamicQrisCard from '@/components/DynamicQrisCard'
import { formatWibDateTime } from '@/lib/formatDisplay'

interface AdminSettingsQrisTabProps {
  initialSettings: {
    siteName: string
    adminPhone: string
    adminPhone2?: string
    adminPin: string
    defaultShippingFee: number
    courierCommissionAmount?: number
    kalurahanFeeAmount?: number
    kalurahanItemFee?: number
    defaultCourierFloatCash?: number
    dailySettlementCutoffHour?: number
    maxSettlementDelayHours?: number
    isMaintenance: boolean
    isOperatingHoursEnabled?: boolean
    operatingOpenHour?: number
    operatingCloseHour?: number
    operatingClosedMessage?: string
    isDistanceShippingEnabled?: boolean
    shippingBaseKm?: number
    shippingExtraFeePerKm?: number
    shippingMaxFee?: number
    shippingRoadFactor?: number
    isQrisEnabled: boolean
    qrisMerchantName: string
    qrisNmid: string
    qrisStaticPayload: string
    isSopAutoEnabled?: boolean
    isAdminWaLogEnabled?: boolean
    sopPendingCancelHours?: number
    sopStuckWarningHours?: number
    sopDeliveredCompleteHours?: number
    sopProcessingCancelHours?: number
    sopCourierTimeoutMinutes?: number
    sopQrisTimeoutMinutes?: number
    estimatedPrepMinutes?: number
    estimatedDeliveryMinutes?: number
    sopLastRunAt?: string | null
  }
  onRefresh: () => Promise<void>
}

export default function AdminSettingsQrisTab({
  initialSettings,
  onRefresh,
}: AdminSettingsQrisTabProps) {
  const [form, setForm] = useState({ ...initialSettings })
  const [isDirty, setIsDirty] = useState(false)
  const [previewNominal, setPreviewNominal] = useState(25000)
  const [saving, setSaving] = useState(false)
  const [saveSuccess, setSaveSuccess] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [decodeMsg, setDecodeMsg] = useState<string | null>(null)

  const updateForm = (updater: (prev: typeof form) => typeof form) => {
    setIsDirty(true)
    setForm(updater)
  }

  React.useEffect(() => {
    if (!isDirty) {
      setForm({ ...initialSettings })
    }
  }, [initialSettings, isDirty])

  const parsedQris = useMemo(
    () => parseQRIS(form.qrisStaticPayload),
    [form.qrisStaticPayload]
  )

  const handlePayloadChange = (raw: string) => {
    const check = parseQRIS(raw)
    updateForm((prev) => ({
      ...prev,
      qrisStaticPayload: raw,
      qrisMerchantName: check.isValid
        ? check.summary?.merchantName || prev.qrisMerchantName
        : prev.qrisMerchantName,
      qrisNmid: check.isValid
        ? check.summary?.nmid || prev.qrisNmid
        : prev.qrisNmid,
    }))
  }

  /**
   * Ekstrak otomatis string EMVCo dari file gambar QRIS Statis menggunakan BarcodeDetector API browser
   */
  const handleDecodeQrFromImage = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0]
    if (!file) return
    setDecodeMsg(null)
    setErrorMsg(null)

    try {
      const DetectorClass = (window as any).BarcodeDetector
      if (!DetectorClass) {
        setErrorMsg(
          'Perangkat ini tidak mendukung baca gambar QR langsung. Silakan pindai gambar QR dengan kamera/scanner lalu tempel hasilnya di kolom kode.'
        )
        return
      }

      const bitmap = await createImageBitmap(file)
      const detector = new DetectorClass({ formats: ['qr_code'] })
      const results = await detector.detect(bitmap)

      if (!results || results.length === 0 || !results[0].rawValue) {
        setErrorMsg('Kode QR tidak terbaca pada gambar tersebut.')
        return
      }

      const rawValue = results[0].rawValue.trim()
      const parsed = parseQRIS(rawValue)
      if (!parsed.isValid) {
        setErrorMsg('Kode QR terdeteksi, namun bukan QRIS Bank atau E-Wallet yang sah.')
        return
      }

      handlePayloadChange(rawValue)
      setDecodeMsg(
        `Berhasil mengekstrak QRIS Resmi: ${parsed.summary?.merchantName} (NMID: ${parsed.summary?.nmid})`
      )
    } catch (err: any) {
      setErrorMsg(
        err?.message || 'Gagal membaca gambar QRIS. Silakan tempel string manual.'
      )
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setErrorMsg(null)
    setSaveSuccess(false)

    const res = await saveAppSettings(form)
    setSaving(false)

    if (res.success) {
      setIsDirty(false)
      setSaveSuccess(true)
      setTimeout(() => setSaveSuccess(false), 3000)
      await onRefresh()
    } else {
      setErrorMsg(res.error || 'Gagal menyimpan pengaturan.')
    }
  }

  return (
    <div className="space-y-6">
    <form onSubmit={handleSubmit} className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Global Config + QRIS Form */}
        <div className="lg:col-span-7 space-y-6">
          {/* Card 1: Pengaturan Umum & Keamanan */}
          <div className="bg-[var(--vibe-surface)] p-6 rounded-2xl border border-[var(--vibe-border)] space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-[var(--vibe-accent-1-lt)] text-[var(--vibe-accent-1)]">
                <Settings className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-black text-[var(--vibe-text-main)]">
                  Pengaturan Umum Aplikasi
                </h3>
                <p className="text-xs font-bold text-[var(--vibe-text-sub)]">
                  Identitas toko, nomor Admin pusat, dan biaya antar
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-[var(--vibe-text-sub)] mb-1">
                  Nama Aplikasi
                </label>
                <input
                  required
                  type="text"
                  value={form.siteName}
                  onChange={(e) => updateForm((prev) => ({ ...prev, siteName: e.target.value }))}
                  className="w-full p-3 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[var(--vibe-text-sub)] mb-1">
                  Nomor WhatsApp Admin Pusat
                </label>
                <input
                  required
                  type="text"
                  value={form.adminPhone}
                  onChange={(e) =>
                    updateForm((prev) => ({ ...prev, adminPhone: e.target.value }))
                  }
                  className="w-full p-3 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[var(--vibe-text-sub)] mb-1">
                  Nomor WhatsApp Admin 2 (Penerima Alert Kritis)
                </label>
                <input
                  type="text"
                  placeholder="+6287742203602"
                  value={form.adminPhone2 || ''}
                  onChange={(e) =>
                    updateForm((prev) => ({ ...prev, adminPhone2: e.target.value }))
                  }
                  className="w-full p-3 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
                />
                <p className="mt-1 text-[11px] font-medium text-[var(--vibe-text-sub)]">
                  Dipakai untuk semua alert kritis admin (verifikasi QRIS, klaim &amp; pengingat QRIS, refund, kendala pesanan, order tanpa kurir, kurir dibekukan 48 jam, dan pendaftaran mitra). Harus berbeda dari Nomor Admin Pusat agar WhatsApp tetap berbunyi.
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-[var(--vibe-text-sub)] mb-1">
                  Biaya Ongkir Flat Kalurahan (Rp)
                </label>
                <input
                  required
                  type="number"
                  min={0}
                  value={form.defaultShippingFee}
                  onChange={(e) =>
                    updateForm((prev) => ({
                      ...prev,
                      defaultShippingFee: Number(e.target.value),
                    }))
                  }
                  className="w-full p-3 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[var(--vibe-text-sub)] mb-1">
                  PIN Login Dasbor Admin (/admin)
                </label>
                <input
                  required
                  type="text"
                  value={form.adminPin}
                  onChange={(e) => updateForm((prev) => ({ ...prev, adminPin: e.target.value }))}
                  className="w-full p-3 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[var(--vibe-text-sub)] mb-1">
                  Upah Kurir per Pesanan (Rp)
                </label>
                <input
                  required
                  type="number"
                  min={0}
                  value={form.courierCommissionAmount ?? 4000}
                  onChange={(e) =>
                    updateForm((prev) => ({
                      ...prev,
                      courierCommissionAmount: Number(e.target.value),
                    }))
                  }
                  className="w-full p-3 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[var(--vibe-text-sub)] mb-1">
                  Kas Kalurahan per Pesanan (Rp)
                </label>
                <input
                  required
                  type="number"
                  min={0}
                  value={form.kalurahanFeeAmount ?? 2000}
                  onChange={(e) =>
                    updateForm((prev) => ({
                      ...prev,
                      kalurahanFeeAmount: Number(e.target.value),
                    }))
                  }
                  className="w-full p-3 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[var(--vibe-text-sub)] mb-1">
                  Tambahan Kas Kalurahan per Item Produk (Rp)
                </label>
                <input
                  required
                  type="number"
                  min={0}
                  value={form.kalurahanItemFee ?? 0}
                  onChange={(e) =>
                    updateForm((prev) => ({
                      ...prev,
                      kalurahanItemFee: Number(e.target.value),
                    }))
                  }
                  className="w-full p-3 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
                />
                <p className="mt-1 text-[11px] text-[var(--vibe-text-sub)]">
                  Biarkan 0 agar harga etalase sama persis dengan harga jual penjual.
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-[var(--vibe-text-sub)] mb-1">
                  Kas Awal Harian Kurir (Rp)
                </label>
                <input
                  required
                  type="number"
                  min={0}
                  step={10000}
                  value={form.defaultCourierFloatCash ?? 100000}
                  onChange={(e) =>
                    updateForm((prev) => ({
                      ...prev,
                      defaultCourierFloatCash: Number(e.target.value),
                    }))
                  }
                  className="w-full p-3 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-[var(--vibe-text-sub)] mb-1">
                    Jam Reset (Waktu Indonesia Barat)
                  </label>
                  <input
                    required
                    type="number"
                    min={0}
                    max={23}
                    value={form.dailySettlementCutoffHour ?? 16}
                    onChange={(e) =>
                      updateForm((prev) => ({
                        ...prev,
                        dailySettlementCutoffHour: Number(e.target.value),
                      }))
                    }
                    className="w-full p-3 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[var(--vibe-text-sub)] mb-1">
                    Maks. Tunda (Jam)
                  </label>
                  <input
                    required
                    type="number"
                    min={1}
                    max={168}
                    value={form.maxSettlementDelayHours ?? 48}
                    onChange={(e) =>
                      updateForm((prev) => ({
                        ...prev,
                        maxSettlementDelayHours: Number(e.target.value),
                      }))
                    }
                    className="w-full p-3 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[var(--vibe-text-sub)] mb-1">
                  Estimasi Penyiapan Penjual (Menit)
                </label>
                <input
                  required
                  type="number"
                  min={1}
                  max={180}
                  value={form.estimatedPrepMinutes ?? 15}
                  onChange={(e) =>
                    updateForm((prev) => ({
                      ...prev,
                      estimatedPrepMinutes: Number(e.target.value),
                    }))
                  }
                  className="w-full p-3 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[var(--vibe-text-sub)] mb-1">
                  Estimasi Pengiriman Kurir (Menit)
                </label>
                <input
                  required
                  type="number"
                  min={1}
                  max={180}
                  value={form.estimatedDeliveryMinutes ?? 20}
                  onChange={(e) =>
                    updateForm((prev) => ({
                      ...prev,
                      estimatedDeliveryMinutes: Number(e.target.value),
                    }))
                  }
                  className="w-full p-3 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
                />
              </div>
            </div>

              {/* Jadwal Jam Operasional & Ongkir Berbasis Jarak */}
              <div className="pt-3 border-t border-[var(--vibe-border)] space-y-4">
                <div className="space-y-3">
                  <label className="inline-flex items-center gap-2.5 text-xs font-black text-[var(--vibe-text-main)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(form.isOperatingHoursEnabled)}
                      onChange={(e) =>
                        updateForm((prev) => ({
                          ...prev,
                          isOperatingHoursEnabled: e.target.checked,
                        }))
                      }
                    />
                    <span>Aktifkan Jam Operasional Otomatis (Waktu Indonesia Barat)</span>
                  </label>
                  {form.isOperatingHoursEnabled && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pl-6">
                      <div>
                        <label className="block text-[11px] font-bold text-[var(--vibe-text-sub)] mb-1">
                          Jam Buka (Waktu Indonesia Barat)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={23}
                          value={form.operatingOpenHour ?? 7}
                          onChange={(e) =>
                            updateForm((prev) => ({
                              ...prev,
                              operatingOpenHour: Number(e.target.value),
                            }))
                          }
                          className="w-full p-2.5 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-[var(--vibe-text-sub)] mb-1">
                          Jam Tutup (Waktu Indonesia Barat)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={23}
                          value={form.operatingCloseHour ?? 16}
                          onChange={(e) =>
                            updateForm((prev) => ({
                              ...prev,
                              operatingCloseHour: Number(e.target.value),
                            }))
                          }
                          className="w-full p-2.5 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-[var(--vibe-text-sub)] mb-1">
                          Pesan Saat Tutup
                        </label>
                        <input
                          type="text"
                          placeholder="Tutup, buka 07:00 WIB"
                          value={form.operatingClosedMessage || ''}
                          onChange={(e) =>
                            updateForm((prev) => ({
                              ...prev,
                              operatingClosedMessage: e.target.value,
                            }))
                          }
                          className="w-full p-2.5 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-xs font-bold"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-3">
                  <label className="inline-flex items-center gap-2.5 text-xs font-black text-[var(--vibe-text-main)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(form.isDistanceShippingEnabled)}
                      onChange={(e) =>
                        updateForm((prev) => ({
                          ...prev,
                          isDistanceShippingEnabled: e.target.checked,
                        }))
                      }
                    />
                    <span>Aktifkan Ongkir &amp; Upah Kurir Berbasis Jarak (Selisih masuk upah kurir)</span>
                  </label>
                  {form.isDistanceShippingEnabled && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pl-6">
                      <div>
                        <label className="block text-[11px] font-bold text-[var(--vibe-text-sub)] mb-1">
                          Jarak Dasar (Km)
                        </label>
                        <input
                          type="number"
                          step="0.1"
                          min={0.1}
                          value={form.shippingBaseKm ?? 1.5}
                          onChange={(e) =>
                            updateForm((prev) => ({
                              ...prev,
                              shippingBaseKm: Number(e.target.value),
                            }))
                          }
                          className="w-full p-2.5 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-[var(--vibe-text-sub)] mb-1">
                          Tambah / Km (Rp)
                        </label>
                        <input
                          type="number"
                          min={0}
                          step={500}
                          value={form.shippingExtraFeePerKm ?? 2000}
                          onChange={(e) =>
                            updateForm((prev) => ({
                              ...prev,
                              shippingExtraFeePerKm: Number(e.target.value),
                            }))
                          }
                          className="w-full p-2.5 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-[var(--vibe-text-sub)] mb-1">
                          Maks. Ongkir (Rp)
                        </label>
                        <input
                          type="number"
                          min={0}
                          step={1000}
                          value={form.shippingMaxFee ?? 15000}
                          onChange={(e) =>
                            updateForm((prev) => ({
                              ...prev,
                              shippingMaxFee: Number(e.target.value),
                            }))
                          }
                          className="w-full p-2.5 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-[var(--vibe-text-sub)] mb-1">
                          Faktor Jalan Desa (×)
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={3}
                          step="0.05"
                          value={form.shippingRoadFactor ?? 1.3}
                          onChange={(e) =>
                            updateForm((prev) => ({
                              ...prev,
                              shippingRoadFactor: Number(e.target.value),
                            }))
                          }
                          className="w-full p-2.5 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-t border-[var(--vibe-border)]">
                <label className="inline-flex items-center gap-2.5 text-xs font-black text-[var(--vibe-text-main)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.isMaintenance}
                    onChange={(e) =>
                      updateForm((prev) => ({ ...prev, isMaintenance: e.target.checked }))
                    }
                  />
                  <span>Aktifkan Mode Pemeliharaan (Tutup Sementara Belanja)</span>
                </label>

                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 rounded-xl bg-[var(--vibe-accent-1)] text-white text-xs font-black hover:opacity-95 transition-opacity inline-flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {saving ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : saveSuccess ? (
                    <>
                      <CheckCircle className="w-4 h-4" />
                      <span>Tersimpan</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-4 h-4" />
                      <span>Simpan Konfigurasi Global</span>
                    </>
                  )}
                </button>
              </div>
              {errorMsg && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-600 text-xs font-bold">
                  {errorMsg}
                </div>
              )}
            </div>

            {/* Card 2: Konfigurasi Dynamic QRIS */}
            <div className="bg-[var(--vibe-surface)] p-6 rounded-2xl border border-[var(--vibe-border)] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-[var(--vibe-accent-1-lt)] text-[var(--vibe-accent-1)]">
                    <QrCode className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-[var(--vibe-text-main)]">
                      Pembayaran QRIS
                    </h3>
                    <p className="text-xs font-bold text-[var(--vibe-text-sub)]">
                      Nominal QRIS otomatis mengikuti total tagihan pembeli
                    </p>
                  </div>
                </div>

                <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[var(--vibe-surface-sub)] text-xs font-black cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.isQrisEnabled}
                    onChange={(e) =>
                      updateForm((prev) => ({ ...prev, isQrisEnabled: e.target.checked }))
                    }
                  />
                  <span>{form.isQrisEnabled ? 'QRIS Aktif' : 'QRIS Nonaktif'}</span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[var(--vibe-text-sub)] mb-1">
                    Nama Merchant QRIS (Maks. 25 Karakter)
                  </label>
                  <input
                    type="text"
                    maxLength={25}
                    value={form.qrisMerchantName}
                    onChange={(e) =>
                      updateForm((prev) => ({ ...prev, qrisMerchantName: e.target.value }))
                    }
                    className="w-full p-3 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[var(--vibe-text-sub)] mb-1">
                    NMID (National Merchant ID)
                  </label>
                  <input
                    type="text"
                    style={{ fontFamily: 'var(--vibe-font-mono)' }}
                    value={form.qrisNmid}
                    onChange={(e) => updateForm((prev) => ({ ...prev, qrisNmid: e.target.value }))}
                    className="w-full p-3 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
                  />
                </div>
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <label className="text-xs font-bold text-[var(--vibe-text-sub)]">
                    Kode QRIS Statis Toko
                  </label>

                  <div className="flex items-center gap-2">
                    <label className="px-2.5 py-1 rounded-lg bg-[var(--vibe-accent-1-lt)] text-[var(--vibe-accent-1)] text-xs font-black cursor-pointer inline-flex items-center gap-1">
                      <Upload className="w-3.5 h-3.5" />
                      <span>Ekstrak dari Gambar QR</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={handleDecodeQrFromImage}
                      />
                    </label>

                    <button
                      type="button"
                      onClick={() => handlePayloadChange(DEFAULT_PAWON_STATIC_QRIS)}
                      className="px-2.5 py-1 rounded-lg bg-[var(--vibe-surface-sub)] text-[var(--vibe-text-sub)] text-xs font-bold inline-flex items-center gap-1 hover:text-[var(--vibe-text-main)]"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Pakai Contoh Default</span>
                    </button>
                  </div>
                </div>

                <textarea
                  rows={4}
                  style={{ fontFamily: 'var(--vibe-font-mono)' }}
                  placeholder="000201010211..."
                  value={form.qrisStaticPayload}
                  onChange={(e) => handlePayloadChange(e.target.value)}
                  className="w-full p-3 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-xs font-bold"
                />

                {/* Live Validation Banner */}
                <div
                  className={`mt-2 p-3 rounded-xl border text-xs font-black flex items-center gap-2 ${parsedQris.isValid
                      ? 'bg-green-50 border-green-200 text-green-700'
                      : 'bg-red-50 border-red-200 text-red-600'
                    }`}
                >
                  {parsedQris.isValid ? (
                    <>
                      <CheckCircle className="w-4 h-4 flex-shrink-0" />
                      <span>
                        QRIS Valid • Merchant: {parsedQris.summary?.merchantName} • Kota:{' '}
                        {parsedQris.summary?.merchantCity}
                      </span>
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="w-4 h-4 flex-shrink-0" />
                      <span>
                        Kode QRIS belum valid. Pastikan seluruh teks kode QRIS tersalin utuh.
                      </span>
                    </>
                  )}
                </div>
              </div>

              {decodeMsg && (
                <div className="p-3 rounded-xl bg-green-50 border border-green-200 text-green-700 text-xs font-bold">
                  {decodeMsg}
                </div>
              )}

              {errorMsg && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-600 text-xs font-bold">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={saving || !parsedQris.isValid}
                className="w-full py-4 rounded-xl bg-[var(--vibe-accent-1)] text-white text-sm font-black hover:opacity-95 transition-opacity flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {saving ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : saveSuccess ? (
                  <>
                    <CheckCircle className="w-5 h-5" />
                    <span>Pengaturan Berhasil Disimpan</span>
                  </>
                ) : (
                  <>
                    <Save className="w-5 h-5" />
                    <span>Simpan Pengaturan</span>
                  </>
                )}
              </button>
            </div>

            {/* Card 3: Aturan SOP Otomatis (Production Worker) */}
            <div className="bg-[var(--vibe-surface)] p-6 rounded-2xl border border-[var(--vibe-border)] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-[var(--vibe-accent-2-lt)] text-amber-700">
                    <Clock className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-[var(--vibe-text-main)]">
                      Aturan Batas Waktu Pesanan
                    </h3>
                    <p className="text-xs font-bold text-[var(--vibe-text-sub)]">
                      Penutupan otomatis pesanan kedaluwarsa &amp; pengalihan antrean kurir
                    </p>
                  </div>
                </div>

                <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[var(--vibe-surface-sub)] text-xs font-black cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.isSopAutoEnabled !== false}
                    onChange={(e) =>
                      updateForm((prev) => ({
                        ...prev,
                        isSopAutoEnabled: e.target.checked,
                      }))
                    }
                  />
                  <span>
                    {form.isSopAutoEnabled !== false ? 'Aktif' : 'Nonaktif'}
                  </span>
                </label>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                <div className="flex flex-col justify-between gap-1.5">
                  <label className="block text-[11px] font-bold text-[var(--vibe-text-sub)] leading-snug">
                    Respons Kurir (Menit)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={form.sopCourierTimeoutMinutes ?? 5}
                    onChange={(e) =>
                      updateForm((prev) => ({
                        ...prev,
                        sopCourierTimeoutMinutes: Number(e.target.value),
                      }))
                    }
                    className="w-full p-2.5 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
                  />
                </div>
                <div className="flex flex-col justify-between gap-1.5">
                  <label className="block text-[11px] font-bold text-[var(--vibe-text-sub)] leading-snug">
                    Timeout QRIS (Menit)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={1440}
                    value={form.sopQrisTimeoutMinutes ?? 20}
                    onChange={(e) =>
                      updateForm((prev) => ({
                        ...prev,
                        sopQrisTimeoutMinutes: Number(e.target.value),
                      }))
                    }
                    className="w-full p-2.5 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
                  />
                </div>
                <div className="flex flex-col justify-between gap-1.5">
                  <label className="block text-[11px] font-bold text-[var(--vibe-text-sub)] leading-snug">
                    Batal Pending (Jam)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={form.sopPendingCancelHours ?? 24}
                    onChange={(e) =>
                      updateForm((prev) => ({
                        ...prev,
                        sopPendingCancelHours: Number(e.target.value),
                      }))
                    }
                    className="w-full p-2.5 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
                  />
                </div>
                <div className="flex flex-col justify-between gap-1.5">
                  <label className="block text-[11px] font-bold text-[var(--vibe-text-sub)] leading-snug">
                    Peringatan Macet (Jam)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={form.sopStuckWarningHours ?? 4}
                    onChange={(e) =>
                      updateForm((prev) => ({
                        ...prev,
                        sopStuckWarningHours: Number(e.target.value),
                      }))
                    }
                    className="w-full p-2.5 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
                  />
                </div>
                <div className="flex flex-col justify-between gap-1.5">
                  <label className="block text-[11px] font-bold text-[var(--vibe-text-sub)] leading-snug">
                    Selesai Delivered (Jam)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={form.sopDeliveredCompleteHours ?? 2}
                    onChange={(e) =>
                      updateForm((prev) => ({
                        ...prev,
                        sopDeliveredCompleteHours: Number(e.target.value),
                      }))
                    }
                    className="w-full p-2.5 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
                  />
                </div>
                <div className="flex flex-col justify-between gap-1.5">
                  <label className="block text-[11px] font-bold text-[var(--vibe-text-sub)] leading-snug">
                    Tutup Macet (Jam)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={form.sopProcessingCancelHours ?? 48}
                    onChange={(e) =>
                      updateForm((prev) => ({
                        ...prev,
                        sopProcessingCancelHours: Number(e.target.value),
                      }))
                    }
                    className="w-full p-2.5 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--vibe-border)] text-xs">
                <span className="font-bold text-[var(--vibe-text-sub)]">
                  Pengecekan otomatis terakhir:{' '}
                  <strong className="text-[var(--vibe-text-main)]">
                    {form.sopLastRunAt
                      ? formatWibDateTime(form.sopLastRunAt)
                      : 'Belum pernah berjalan'}
                  </strong>
                </span>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-[var(--vibe-text-main)] text-white text-xs font-black"
                >
                  Simpan Aturan
                </button>
              </div>
            </div>

            {/* Card 4: Log WhatsApp Admin (Penghemat Kuota) */}
            <div className="bg-[var(--vibe-surface)] p-6 rounded-2xl border border-[var(--vibe-border)] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-[var(--vibe-accent-2-lt)] text-emerald-700">
                    <MessageCircle className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-[var(--vibe-text-main)]">
                      Log WhatsApp ke Admin
                    </h3>
                    <p className="text-xs font-bold text-[var(--vibe-text-sub)]">
                      Hemat kuota: progres pesanan cukup dilihat di Pusat Kendali
                    </p>
                  </div>
                </div>

                <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[var(--vibe-surface-sub)] text-xs font-black cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.isAdminWaLogEnabled === true}
                    onChange={(e) =>
                      updateForm((prev) => ({
                        ...prev,
                        isAdminWaLogEnabled: e.target.checked,
                      }))
                    }
                  />
                  <span>
                    {form.isAdminWaLogEnabled === true ? 'Aktif' : 'Hemat (Nonaktif)'}
                  </span>
                </label>
              </div>

              <p className="text-xs font-bold text-[var(--vibe-text-sub)] leading-relaxed">
                {form.isAdminWaLogEnabled === true
                  ? 'Semua progres pesanan (checkout, kurir menerima tugas, diantar, tiba, tutup buku) dikirim ke admin. Boros kuota, pakai hanya saat butuh audit penuh.'
                  : 'Hanya pesan kritis yang dikirim: verifikasi QRIS, refund, penugasan kurir manual, serta semua notifikasi pembeli, penjual, dan kurir. Riwayat lengkap tetap ada di Pusat Kendali.'}
              </p>

              <div className="flex justify-end pt-2 border-t border-[var(--vibe-border)]">
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-[var(--vibe-text-main)] text-white text-xs font-black"
                >
                  Simpan Pengaturan
                </button>
              </div>
            </div>
          </div>

          {/* Right Column: QRIS Scan Tester */}
          <div className="lg:col-span-5 space-y-4">
            <div className="bg-[var(--vibe-surface)] p-6 rounded-2xl border border-[var(--vibe-border)] space-y-4">
              <div>
                <h3 className="text-base font-black text-[var(--vibe-text-main)]">
                  Uji Coba Scan QRIS
                </h3>
                <p className="text-xs font-bold text-[var(--vibe-text-sub)]">
                  Pindai dengan aplikasi pembayaran memakai contoh nominal
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-[var(--vibe-text-sub)] mb-1">
                  Nominal Simulasi Tagihan (Rp)
                </label>
                <input
                  type="number"
                  min={500}
                  step={500}
                  value={previewNominal}
                  onChange={(e) =>
                    setPreviewNominal(Math.max(500, Number(e.target.value) || 500))
                  }
                  className="w-full p-3 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-black"
                />
              </div>

              <DynamicQrisCard
                amount={previewNominal}
                merchantName={form.qrisMerchantName}
                nmid={form.qrisNmid}
                staticPayload={
                  parsedQris.isValid
                    ? form.qrisStaticPayload
                    : DEFAULT_PAWON_STATIC_QRIS
                }
              />
            </div>
          </div>
        </div>
    </form>

      {/* Gateway WhatsApp (Fonnte) — form terpisah agar tidak nesting */}
      <FonnteGatewayCard />
      <ActivityLogsCard />
    </div>
  )
}

/**
 * Kartu pengaturan gateway WhatsApp (Fonnte): token dikelola langsung dari
 * menu Admin tanpa menyentuh kode/variabel lingkungan.
 */
function FonnteGatewayCard() {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const [tokenInput, setTokenInput] = useState('')
  const [hasToken, setHasToken] = useState(false)
  const [tokenMasked, setTokenMasked] = useState('')

  React.useEffect(() => {
    fetchFonnteSettingsAction()
      .then((res) => {
        if (res.success && res.data) {
          setHasToken(res.data.hasToken)
          setTokenMasked(res.data.tokenMasked)
        }
        setLoading(false)
      })
      .catch(() => setLoading(false))
  }, [])

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setMessage(null)
    const res = await saveFonnteSettingsAction({
      // Kolom token kosong = pertahankan token lama (bukan hapus)
      token: tokenInput.trim() || undefined,
    })
    setSaving(false)
    if (res.success) {
      setTokenInput('')
      setMessage({ type: 'success', text: 'Pengaturan gateway WhatsApp tersimpan.' })
      fetchFonnteSettingsAction().then((r) => {
        if (r.success && r.data) {
          setHasToken(r.data.hasToken)
          setTokenMasked(r.data.tokenMasked)
        }
      })
    } else {
      setMessage({ type: 'error', text: res.error || 'Gagal menyimpan pengaturan.' })
    }
  }

  if (loading) {
    return (
      <div className="bg-[var(--vibe-surface)] p-6 rounded-2xl border border-[var(--vibe-border)]">
        <div className="flex items-center gap-2 text-sm font-bold text-[var(--vibe-text-sub)]">
          <Loader2 className="w-4 h-4 animate-spin" /> Memuat pengaturan gateway WhatsApp…
        </div>
      </div>
    )
  }

  return (
    <form onSubmit={handleSave} className="bg-[var(--vibe-surface)] p-6 rounded-2xl border border-[var(--vibe-border)] space-y-4">
      <div className="flex items-center gap-2.5">
        <div className="p-2 rounded-xl bg-[var(--vibe-accent-1-lt)] text-[var(--vibe-accent-1)]">
          <MessageCircle className="w-5 h-5" />
        </div>
        <div>
          <h3 className="text-base font-black text-[var(--vibe-text-main)]">
            Gateway WhatsApp (Fonnte)
          </h3>
          <p className="text-xs font-bold text-[var(--vibe-text-sub)]">
            Token dikirim langsung ke gateway Fonnte — berlaku setelah disimpan
          </p>
        </div>
        <span className="ml-auto text-[11px] font-black px-2.5 py-1 rounded-full bg-[var(--vibe-accent-1-lt)] text-[var(--vibe-accent-1)]">
          {hasToken ? 'Token aktif' : 'Belum ada token'}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-4">
        <div>
          <label className="block text-xs font-bold text-[var(--vibe-text-sub)] mb-1">
            API Token Fonnte
          </label>
          <input
            type="password"
            autoComplete="off"
            placeholder={hasToken ? `Tersimpan (${tokenMasked}) — kosongkan untuk mempertahankan` : 'Tempel API token dari dashboard Fonnte'}
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            className="w-full p-3 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
          />
        </div>
      </div>

      {message && (
        <p
          className={`text-xs font-bold ${
            message.type === 'success' ? 'text-green-600' : 'text-red-600'
          }`}
        >
          {message.text}
        </p>
      )}

      <div className="flex justify-end pt-2 border-t border-[var(--vibe-border)]">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--vibe-text-main)] text-white text-xs font-black disabled:opacity-50"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          Simpan Gateway
        </button>
      </div>
    </form>
  )
}

function ActivityLogsCard() {
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [search, setSearch] = useState('')
  const [logs, setLogs] = useState<any[]>([])

  const load = async (q = search) => {
    setLoading(true)
    const res = await fetchActivityLogsAction({ page: 1, pageSize: 20, search: q })
    if (res.success && Array.isArray(res.data)) setLogs(res.data)
    setLoading(false)
  }

  return (
    <div className="bg-[var(--vibe-surface)] rounded-2xl border border-[var(--vibe-border)] p-4 sm:p-5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
            <Shield className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-black text-[var(--vibe-text-main)]">
              Log Aktivitas &amp; IP
            </h3>
            <p className="text-[11px] font-medium text-[var(--vibe-text-sub)]">
              Riwayat akses login, ubah pengaturan, &amp; transaksi (retensi 90 hari).
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            const next = !open
            setOpen(next)
            if (next && logs.length === 0) void load('')
          }}
          className="px-3 py-1.5 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-xs font-bold shrink-0"
        >
          {open ? 'Tutup' : 'Lihat Log'}
        </button>
      </div>

      {open && (
        <div className="space-y-2.5 pt-2 border-t border-[var(--vibe-border)]">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void load(search)
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari IP, aksi, atau ID..."
              className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-xs font-semibold"
            />
            <button
              type="submit"
              disabled={loading}
              className="px-3 py-2 rounded-xl bg-[var(--vibe-text-main)] text-white text-xs font-bold shrink-0"
            >
              {loading ? '...' : 'Muat'}
            </button>
          </form>

          <div className="space-y-2 max-h-80 overflow-y-auto">
            {logs.map((row) => (
              <div
                key={row.id}
                className="p-2.5 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-xs space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[var(--vibe-text-main)] truncate">
                    {row.summary || row.action}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-black shrink-0 ${
                      row.status === 'failed'
                        ? 'bg-red-100 text-red-700'
                        : 'bg-emerald-100 text-emerald-700'
                    }`}
                  >
                    {row.status}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[var(--vibe-text-sub)]">
                  <span>{row.actorName || row.actorRole}</span>
                  <span>IP: {row.ipAddress || '-'}</span>
                  <span>{formatWibDateTime(row.createdAt)}</span>
                </div>
              </div>
            ))}
            {!loading && logs.length === 0 && (
              <p className="text-center text-xs text-[var(--vibe-text-sub)] py-4">
                Belum ada log aktivitas.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
