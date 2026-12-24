'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Store,
  Truck,
  Users,
  Plus,
  Edit3,
  Trash2,
  CheckCircle,
  Power,
  KeyRound,
  Upload,
  Loader2,
  X,
  MapPin,
  Search,
  Download,
  Star,
  AlertTriangle,
} from 'lucide-react'
import {
  saveVendor,
  saveCourier,
  saveCustomer,
  adminDeleteDocument,
  adminDeleteReview,
  uploadAdminImage,
  fetchReviewsPageAction,
} from '@/app/actions/admin'
import { PONDOKREJO_DUSUNS } from '@/lib/shippingCalculator'
import { matchQuery } from '@/lib/listFilter'

const REVIEW_PAGE_SIZE = 25

interface AdminPartnersTabProps {
  vendors: any[]
  couriers: any[]
  customers: any[]
  onRefresh: () => Promise<void>
  incompleteTotal?: number
  onOpenIncompleteModal?: () => void
  focusPartner?: { subTab: 'vendors' | 'couriers'; name: string; seq: number } | null
}

export default function AdminPartnersTab({
  vendors,
  couriers,
  customers,
  onRefresh,
  incompleteTotal = 0,
  onOpenIncompleteModal,
  focusPartner,
}: AdminPartnersTabProps) {
  const [subTab, setSubTab] = useState<'vendors' | 'couriers' | 'customers' | 'reviews'>('vendors')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)

  const [vendorModal, setVendorModal] = useState<any | null>(null)
  const [courierModal, setCourierModal] = useState<any | null>(null)
  const [courierModalError, setCourierModalError] = useState<string | null>(null)
  const [customerModal, setCustomerModal] = useState<any | null>(null)
  const [partnerSearch, setPartnerSearch] = useState('')

  useEffect(() => {
    if (!focusPartner) return
    setSubTab(focusPartner.subTab)
    setPartnerSearch(focusPartner.name)
  }, [focusPartner])

  // Ulasan dibaca per halaman dari server agar tidak lagi terpotong diam-diam
  // pada 100 baris teratas.
  const [reviewPage, setReviewPage] = useState(1)
  const [reviewData, setReviewData] = useState<{
    items: any[]
    total: number
    pageSize: number
  }>({ items: [], total: 0, pageSize: REVIEW_PAGE_SIZE })
  const [reviewLoading, setReviewLoading] = useState(false)

  const loadReviewPage = useCallback(async (page: number) => {
    setReviewLoading(true)
    const res = await fetchReviewsPageAction(page, REVIEW_PAGE_SIZE)
    setReviewLoading(false)
    if (res.success && res.data) {
      setReviewData({
        items: res.data.items,
        total: res.data.total,
        pageSize: res.data.pageSize,
      })
      setReviewPage(res.data.page)
    }
  }, [])

  useEffect(() => {
    if (subTab === 'reviews' && reviewData.items.length === 0) void loadReviewPage(1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subTab])

  const reviewLastPage = Math.max(1, Math.ceil(reviewData.total / reviewData.pageSize))

  // Satu kotak pencarian untuk semua sub-tab; datanya sudah dimuat penuh,
  // jadi penyaringan lokal lebih cepat daripada round-trip server tiap ketikan.
  const visibleVendors = useMemo(
    () => matchQuery(vendors, partnerSearch, (v) => [v.name, v.dusun, v.phone]),
    [vendors, partnerSearch]
  )
  const visibleCouriers = useMemo(
    () => matchQuery(couriers, partnerSearch, (c) => [c.name, c.dusun, c.phone]),
    [couriers, partnerSearch]
  )
  const filteredCustomers = useMemo(
    () => matchQuery(customers, partnerSearch, (c) => [c.name, c.phone, c.address]),
    [customers, partnerSearch]
  )
  const visibleReviews = useMemo(
    () => matchQuery(reviewData.items, partnerSearch, (r) => [r.reviewerName, r.comment, r.vendorName]),
    [reviewData.items, partnerSearch]
  )

  const exportCustomersCsv = () => {
    const safeCell = (val: unknown) => {
      const s = String(val ?? '').replace(/"/g, '""')
      const neutralized = /^[=+\-@]/.test(s) ? `'${s}` : s
      return `"${neutralized}"`
    }
    const headers = ['Nama', 'WhatsApp', 'Alamat & Patokan', 'Status Verifikasi', 'Order Sukses', 'Order Batal', 'PIN']
    const rows = filteredCustomers.map((c) => [
      safeCell(c.name),
      safeCell(c.phone),
      safeCell(c.address),
      safeCell(c.isVerified ? 'Terverifikasi' : 'Belum Verifikasi'),
      safeCell(c.successfulOrders ?? 0),
      safeCell(c.failedOrders ?? 0),
      safeCell(c.pin || '123456'),
    ])
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = 'data-warga-pawon.csv'
    link.click()
  }

  const handleImageUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    onSuccess: (assetId: string, url: string) => void
  ) => {
    const file = e.target.files?.[0]
    if (!file) return
    setUploading(true)
    const fd = new FormData()
    fd.append('file', file)
    const res = await uploadAdminImage(fd)
    setUploading(false)
    if (res.success && res.assetId && res.url) {
      onSuccess(res.assetId, res.url)
    } else {
      alert(res.error || 'Gagal mengunggah gambar.')
    }
  }

  const handleQuickToggleVendor = async (
    vendor: any,
    field: 'isVerified' | 'isOpen'
  ) => {
    setBusyId(vendor._id)
    const res = await saveVendor({
      _id: vendor._id,
      name: vendor.name,
      phone: vendor.phone,
      pin: vendor.pin || '123456',
      address: vendor.address || '',
      dusun: vendor.dusun || '',
      description: vendor.description || '',
      businessType: vendor.businessType || 'product',
      isOpen: field === 'isOpen' ? !vendor.isOpen : Boolean(vendor.isOpen),
      closingMessage: vendor.closingMessage || '',
      isVerified:
        field === 'isVerified' ? !vendor.isVerified : Boolean(vendor.isVerified),
      latitude: vendor.latitude ?? null,
      longitude: vendor.longitude ?? null,
      logoAssetId: vendor.logoAssetId,
    })
    setBusyId(null)
    if (res.success) await onRefresh()
    else alert(res.error)
  }

  const handleQuickToggleCourier = async (courier: any) => {
    setBusyId(courier._id)
    const res = await saveCourier({
      _id: courier._id,
      name: courier.name ?? '',
      phone: courier.phone ?? '',
      pin: courier.pin || '123456',
      isActive: !courier.isActive,
      statusMessage: courier.statusMessage ?? '',
    })
    setBusyId(null)
    if (res.success) await onRefresh()
    else alert(res.error)
  }

  const handleDelete = async (id: string, kind: string, label: string) => {
    if (!confirm(`Hapus ${label} secara permanen?`)) return
    setBusyId(id)
    const res = await adminDeleteDocument(id, kind)
    if (!res.success && (res as { requiresForce?: boolean }).requiresForce) {
      const okForce = confirm(
        `${res.error}\n\nGunakan HAPUS PAKSA?\n• Data ${label} (serta produk/jasanya jika UMKM) akan dihapus.\n• Riwayat transaksi & laporan keuangan yang sudah ada TETAP DIPERTAHANKAN sebagai arsip.`
      )
      if (okForce) {
        const forceRes = await adminDeleteDocument(id, kind, { force: true })
        setBusyId(null)
        if (forceRes.success) await onRefresh()
        else alert(forceRes.error || 'Gagal menghapus paksa dokumen.')
        return
      }
      setBusyId(null)
      return
    }
    setBusyId(null)
    if (res.success) await onRefresh()
    else alert(res.error)
  }

  return (
    <div className="space-y-6">
      {incompleteTotal > 0 && onOpenIncompleteModal && (
        <div className="bg-amber-50 border border-amber-200 p-3.5 sm:p-4 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5 sm:mt-0" />
            <p className="text-xs font-bold text-amber-900 leading-relaxed">
              {incompleteTotal} kurir atau toko belum lengkap data padukuhan, alamat, atau titik GPS.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenIncompleteModal}
            className="w-full sm:w-auto px-3.5 py-2 rounded-xl bg-amber-600 text-white text-xs font-black hover:bg-amber-700 transition-colors shrink-0 min-h-[36px]"
          >
            Lihat Daftar
          </button>
        </div>
      )}

      {/* Sub-navigation + Add button */}
      <div className="bg-[var(--vibe-surface)] p-3.5 sm:p-4 rounded-2xl border border-[var(--vibe-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5 sm:flex-wrap sm:pb-0">
          <button
            type="button"
            onClick={() => setSubTab('vendors')}
            className={`px-3.5 py-2 sm:px-4 sm:py-2.5 rounded-xl text-xs font-black inline-flex items-center gap-2 whitespace-nowrap shrink-0 min-h-[36px] ${
              subTab === 'vendors'
                ? 'bg-[var(--vibe-accent-1)] text-white'
                : 'bg-[var(--vibe-surface-sub)] text-[var(--vibe-text-sub)]'
            }`}
          >
            <Store className="w-4 h-4 shrink-0" />
            <span>Penjual UMKM ({vendors.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('couriers')}
            className={`px-3.5 py-2 sm:px-4 sm:py-2.5 rounded-xl text-xs font-black inline-flex items-center gap-2 whitespace-nowrap shrink-0 min-h-[36px] ${
              subTab === 'couriers'
                ? 'bg-[var(--vibe-accent-1)] text-white'
                : 'bg-[var(--vibe-surface-sub)] text-[var(--vibe-text-sub)]'
            }`}
          >
            <Truck className="w-4 h-4 shrink-0" />
            <span>Kurir Kalurahan ({couriers.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('customers')}
            className={`px-3.5 py-2 sm:px-4 sm:py-2.5 rounded-xl text-xs font-black inline-flex items-center gap-2 whitespace-nowrap shrink-0 min-h-[36px] ${
              subTab === 'customers'
                ? 'bg-[var(--vibe-accent-1)] text-white'
                : 'bg-[var(--vibe-surface-sub)] text-[var(--vibe-text-sub)]'
            }`}
          >
            <Users className="w-4 h-4 shrink-0" />
            <span>Data Warga ({customers.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('reviews')}
            className={`px-3.5 py-2 sm:px-4 sm:py-2.5 rounded-xl text-xs font-black inline-flex items-center gap-2 whitespace-nowrap shrink-0 min-h-[36px] ${
              subTab === 'reviews'
                ? 'bg-[var(--vibe-accent-1)] text-white'
                : 'bg-[var(--vibe-surface-sub)] text-[var(--vibe-text-sub)]'
            }`}
          >
            <Star className="w-4 h-4 shrink-0" />
            <span>Ulasan ({reviewData.total})</span>
          </button>
        </div>

        <div className="relative w-full sm:w-72 shrink-0">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--vibe-text-sub)]" />
          <input
            type="text"
            value={partnerSearch}
            onChange={(e) => setPartnerSearch(e.target.value)}
            placeholder="Cari vendor, kurir, warga, ulasan..."
            aria-label="Cari mitra"
            className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-xs font-bold text-[var(--vibe-text-main)] outline-none focus:border-[var(--vibe-accent-1)] min-h-[38px]"
          />
        </div>

        {subTab === 'vendors' && (
          <button
            type="button"
            onClick={() =>
              setVendorModal({
                name: '',
                phone: '',
                pin: '123456',
                address: '',
                dusun: '',
                description: '',
                businessType: 'product',
                isOpen: true,
                closingMessage: '',
                isVerified: true,
                logoAssetId: '',
                logoUrl: '',
              })
            }
            className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-[var(--vibe-text-main)] text-white text-xs font-black inline-flex items-center justify-center gap-2 shrink-0 min-h-[38px]"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah UMKM</span>
          </button>
        )}

        {subTab === 'couriers' && (
          <button
            type="button"
            onClick={() => {
              setCourierModalError(null)
              setCourierModal({
                name: '',
                phone: '',
                pin: '123456',
                isActive: true,
                statusMessage: '',
                vehicleInfo: '',
                plateNumber: '',
                dusun: '',
                address: '',
                latitude: null,
                longitude: null,
                photoAssetId: '',
                photoUrl: '',
              })
            }}
            className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-[var(--vibe-text-main)] text-white text-xs font-black inline-flex items-center justify-center gap-2 shrink-0 min-h-[38px]"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Kurir</span>
          </button>
        )}

        {subTab === 'customers' && (
          <button
            type="button"
            onClick={() =>
              setCustomerModal({
                name: '',
                phone: '',
                address: '',
                pin: '123456',
                isVerified: true,
              })
            }
            className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-[var(--vibe-text-main)] text-white text-xs font-black inline-flex items-center justify-center gap-2 shrink-0 min-h-[38px]"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Warga</span>
          </button>
        )}
      </div>

      {/* 1. VENDORS LIST */}
      {subTab === 'vendors' && visibleVendors.length === 0 && (
        <p className="text-sm font-bold text-[var(--vibe-text-sub)]">
          {partnerSearch.trim()
            ? `Tidak ada vendor yang cocok dengan “${partnerSearch.trim()}”.`
            : 'Belum ada vendor terdaftar.'}
        </p>
      )}
      {subTab === 'vendors' && visibleVendors.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visibleVendors.map((v) => (
            <div
              key={v._id}
              className="bg-[var(--vibe-surface)] p-5 rounded-2xl border border-[var(--vibe-border)] flex flex-col justify-between gap-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  {v.logoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={v.logoUrl}
                      alt={v.name}
                      className="w-12 h-12 rounded-xl object-cover border border-[var(--vibe-border)]"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-xl bg-[var(--vibe-surface-sub)] flex items-center justify-center text-[var(--vibe-text-sub)] font-black">
                      {v.name?.charAt(0)}
                    </div>
                  )}
                  <div>
                    <h4 className="text-base font-black text-[var(--vibe-text-main)]">
                      {v.name}
                    </h4>
                    <p className="text-xs font-bold text-[var(--vibe-text-sub)]">
                      WA: {v.phone} • PIN: {v.pin || '123456'}
                    </p>
                    <p className="text-[11px] font-bold text-[var(--vibe-text-sub)] mt-0.5">
                      {v.businessType === 'service' ? 'Jasa & Layanan' : 'Produk Barang'} •{' '}
                      {v.address || 'Pondokrejo'}
                    </p>
                    {(typeof v.latitude !== 'number' || typeof v.longitude !== 'number') && (
                      <p className="text-[11px] font-bold text-amber-700 mt-1">
                        Koordinat lokasi toko belum diatur
                      </p>
                    )}
                    {Number(v.ratingCount) > 0 && (
                      <p className="text-[11px] font-black text-amber-600 inline-flex items-center gap-1 mt-1">
                        <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                        <span>
                          {Number(v.ratingAvg || 0).toFixed(1)} ({v.ratingCount} ulasan)
                        </span>
                      </p>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--vibe-border)]">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busyId === v._id}
                    onClick={() => handleQuickToggleVendor(v, 'isVerified')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-black inline-flex items-center gap-1.5 ${
                      v.isVerified
                        ? 'bg-green-100 text-green-700'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    <CheckCircle className="w-3.5 h-3.5" />
                    <span>{v.isVerified ? 'Terverifikasi' : 'Belum Verifikasi'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={busyId === v._id}
                    onClick={() => handleQuickToggleVendor(v, 'isOpen')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-black inline-flex items-center gap-1.5 ${
                      v.isOpen
                        ? 'bg-blue-50 text-blue-700'
                        : 'bg-red-50 text-red-600'
                    }`}
                  >
                    <Power className="w-3.5 h-3.5" />
                    <span>{v.isOpen ? 'Toko Buka' : 'Toko Tutup'}</span>
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setVendorModal({ ...v })}
                    className="p-2 rounded-xl bg-[var(--vibe-surface-sub)] text-[var(--vibe-text-main)]"
                    title="Edit UMKM"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(v._id, 'vendor', `UMKM ${v.name}`)}
                    className="p-2 rounded-xl bg-red-50 text-red-600"
                    title="Hapus UMKM"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 2. COURIERS LIST */}
      {subTab === 'couriers' && visibleCouriers.length === 0 && (
        <p className="text-sm font-bold text-[var(--vibe-text-sub)]">
          {partnerSearch.trim()
            ? `Tidak ada kurir yang cocok dengan “${partnerSearch.trim()}”.`
            : 'Belum ada kurir terdaftar.'}
        </p>
      )}
      {subTab === 'couriers' && visibleCouriers.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {visibleCouriers.map((c) => (
            <div
              key={c._id}
              className="bg-[var(--vibe-surface)] p-5 rounded-2xl border border-[var(--vibe-border)] flex flex-col justify-between gap-4"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    {c.photoUrl ? (
                      <img
                        src={c.photoUrl}
                        alt={c.name}
                        className="w-11 h-11 rounded-full object-cover border border-[var(--vibe-border)] flex-shrink-0"
                      />
                    ) : (
                      <div className="w-11 h-11 rounded-full bg-[var(--vibe-surface-sub)] flex items-center justify-center flex-shrink-0 text-[var(--vibe-text-sub)]">
                        <Truck className="w-5 h-5" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <h4 className="text-base font-black text-[var(--vibe-text-main)] truncate">
                        {c.name}
                      </h4>
                      <p className="text-xs font-bold text-[var(--vibe-text-sub)]">
                        WA: {c.phone}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyId === c._id}
                    onClick={() => handleQuickToggleCourier(c)}
                    className={`px-3 py-1 rounded-full text-xs font-black flex-shrink-0 ${
                      c.isActive
                        ? 'bg-green-100 text-green-700'
                        : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {c.isActive ? 'Aktif Bertugas' : 'Libur / Nonaktif'}
                  </button>
                </div>
                {(c.vehicleInfo || c.plateNumber) && (
                  <p className="text-xs font-bold text-[var(--vibe-text-main)] bg-[var(--vibe-surface-sub)] px-2.5 py-1.5 rounded-xl mt-2">
                    Kendaraan: {c.vehicleInfo || '-'} {c.plateNumber ? `(${c.plateNumber})` : ''}
                  </p>
                )}
                <p className="text-xs font-bold text-[var(--vibe-text-sub)] inline-flex items-center gap-1 mt-1.5">
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>PIN Portal: {c.pin || '123456'}</span>
                </p>
                {(c.dusun || c.address) && (
                  <p className="text-xs font-bold text-[var(--vibe-text-sub)] flex items-center gap-1 mt-1">
                    <MapPin className="w-3.5 h-3.5 text-green-600 shrink-0" />
                    <span>{[c.dusun, c.address].filter(Boolean).join(' - ')}</span>
                  </p>
                )}
                {(typeof c.latitude !== 'number' || typeof c.longitude !== 'number') && (
                  <p className="text-[11px] font-bold text-amber-700 mt-1">
                    Titik lokasi belum disetel
                  </p>
                )}
                {Number(c.ratingCount) > 0 && (
                  <p className="text-xs font-black text-amber-600 inline-flex items-center gap-1 mt-1 ml-3">
                    <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                    <span>
                      {Number(c.ratingAvg || 0).toFixed(1)} ({c.ratingCount})
                    </span>
                  </p>
                )}
                {c.statusMessage && (
                  <p className="text-xs bg-[var(--vibe-surface-sub)] p-2 rounded-xl mt-2 font-bold text-[var(--vibe-text-sub)]">
                    Status: {c.statusMessage}
                  </p>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[var(--vibe-border)]">
                <button
                  type="button"
                  onClick={() => {
                    setCourierModalError(null)
                    setCourierModal({
                      ...c,
                      name: c.name ?? '',
                      phone: c.phone ?? '',
                      pin: c.pin ?? '123456',
                      statusMessage: c.statusMessage ?? '',
                      vehicleInfo: c.vehicleInfo ?? '',
                      plateNumber: c.plateNumber ?? '',
                      photoUrl: c.photoUrl ?? '',
                    })
                  }}
                  className="px-3 py-1.5 rounded-xl bg-[var(--vibe-surface-sub)] text-xs font-black inline-flex items-center gap-1.5"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Ubah</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(c._id, 'courier', `Kurir ${c.name}`)}
                  className="p-2 rounded-xl bg-red-50 text-red-600"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 3. CUSTOMERS TABLE */}
      {subTab === 'customers' && (
        <div className="space-y-4">
          <div className="bg-[var(--vibe-surface)] p-4 rounded-2xl border border-[var(--vibe-border)] flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs font-bold text-[var(--vibe-text-sub)]">
              Menampilkan {filteredCustomers.length} dari {customers.length} warga
              {partnerSearch.trim() && ` untuk pencarian “${partnerSearch.trim()}”`}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={exportCustomersCsv}
                className="px-3.5 py-2 rounded-xl bg-[var(--vibe-surface-sub)] text-xs font-black inline-flex items-center gap-1.5 border border-[var(--vibe-border)]"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Ekspor CSV</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setCustomerModal({
                    name: '',
                    phone: '',
                    address: '',
                    pin: '123456',
                    isVerified: true,
                  })
                }
                className="px-3.5 py-2 rounded-xl bg-[var(--vibe-accent-1)] text-white text-xs font-black inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah Warga</span>
              </button>
            </div>
          </div>

          <div className="bg-[var(--vibe-surface)] rounded-2xl border border-[var(--vibe-border)] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[720px]">
                <thead>
                  <tr className="bg-[var(--vibe-surface-sub)] border-b border-[var(--vibe-border)] text-[11px] font-black uppercase tracking-wider text-[var(--vibe-text-sub)]">
                    <th className="py-3 px-4">Nama Warga</th>
                    <th className="py-3 px-4">WhatsApp</th>
                    <th className="py-3 px-4">Alamat &amp; Patokan</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Riwayat</th>
                    <th className="py-3 px-4">PIN</th>
                    <th className="py-3 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--vibe-border)] text-xs">
                  {filteredCustomers.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-[var(--vibe-text-sub)] font-bold">
                        Tidak ada data warga yang cocok.
                      </td>
                    </tr>
                  ) : (
                    filteredCustomers.map((cust) => (
                      <tr key={cust._id} className="hover:bg-[var(--vibe-surface-sub)]/60">
                        <td className="py-3 px-4 font-black text-[var(--vibe-text-main)]">
                          {cust.name}
                        </td>
                        <td className="py-3 px-4 font-bold text-[var(--vibe-text-sub)]">
                          {cust.phone}
                        </td>
                        <td className="py-3 px-4 text-[var(--vibe-text-sub)] max-w-[260px]">
                          <span className="line-clamp-2">{cust.address || '-'}</span>
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`px-2.5 py-1 rounded-full text-[11px] font-black whitespace-nowrap ${
                              cust.isVerified
                                ? 'bg-green-100 text-green-700'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {cust.isVerified ? 'Terverifikasi' : 'Belum Verifikasi'}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-bold text-[var(--vibe-text-main)] whitespace-nowrap">
                          <span className="text-green-700">{cust.successfulOrders ?? 0} sukses</span>
                          {' • '}
                          <span className="text-red-600">{cust.failedOrders ?? 0} batal</span>
                        </td>
                        <td className="py-3 px-4 font-mono font-bold text-[var(--vibe-text-sub)]">
                          {cust.pin || '123456'}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setCustomerModal({ ...cust })}
                              className="px-2.5 py-1.5 rounded-lg bg-[var(--vibe-surface-sub)] text-xs font-black inline-flex items-center gap-1"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Ubah</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(cust._id, 'customer', `Data Warga ${cust.name}`)}
                              className="p-1.5 rounded-lg bg-red-50 text-red-600"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 4. REVIEWS MODERATION LIST */}
      {subTab === 'reviews' && (
        <div className="bg-[var(--vibe-surface)] rounded-2xl border border-[var(--vibe-border)] overflow-hidden">
          {reviewLoading ? (
            <div className="p-10 text-center text-sm font-bold text-[var(--vibe-text-sub)]">
              Memuat ulasan...
            </div>
          ) : visibleReviews.length === 0 ? (
            <div className="p-10 text-center text-sm font-bold text-[var(--vibe-text-sub)]">
              {partnerSearch.trim()
                ? `Tidak ada ulasan yang cocok dengan “${partnerSearch.trim()}”.`
                : 'Belum ada bintang atau ulasan masuk dari pembeli.'}
            </div>
          ) : (
            <div className="divide-y divide-[var(--vibe-border)]">
              {visibleReviews.map((rev) => (
                <div key={rev._id} className="p-4 flex items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-black">
                        <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                        {rev.rating}/5
                      </span>
                      <span className="text-xs font-black text-[var(--vibe-text-main)]">
                        {rev.targetType === 'courier'
                          ? `Kurir: ${rev.courierName || '-'}`
                          : `Toko: ${rev.vendorName || '-'}`}
                      </span>
                      <span className="text-[11px] font-bold text-[var(--vibe-text-sub)]">
                        oleh {rev.reviewerName} • {rev.orderNumber}
                      </span>
                    </div>
                    {rev.comment && (
                      <p className="text-xs text-[var(--vibe-text-main)] leading-relaxed">
                        &ldquo;{rev.comment}&rdquo;
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={busyId === rev._id}
                    onClick={async () => {
                      if (!confirm('Hapus ulasan ini dari publik & hitung ulang rata-rata bintang?'))
                        return
                      setBusyId(rev._id)
                      const res = await adminDeleteReview(rev._id)
                      setBusyId(null)
                      if (res.success) await onRefresh()
                      else alert(res.error)
                    }}
                    className="p-2 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 shrink-0"
                    title="Hapus Ulasan"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {reviewLastPage > 1 && !reviewLoading && (
            <div className="flex items-center justify-between gap-3 p-4 border-t border-[var(--vibe-border)]">
              <p className="text-xs font-bold text-[var(--vibe-text-sub)]">
                Halaman {reviewPage} dari {reviewLastPage} · {reviewData.total} ulasan
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={reviewPage <= 1}
                  onClick={() => void loadReviewPage(Math.max(1, reviewPage - 1))}
                  className="px-3 py-2 rounded-xl bg-[var(--vibe-surface-sub)] text-xs font-black disabled:opacity-40"
                >
                  Sebelumnya
                </button>
                <button
                  type="button"
                  disabled={reviewPage >= reviewLastPage}
                  onClick={() => void loadReviewPage(Math.min(reviewLastPage, reviewPage + 1))}
                  className="px-3 py-2 rounded-xl bg-[var(--vibe-surface-sub)] text-xs font-black disabled:opacity-40"
                >
                  Berikutnya
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* VENDOR MODAL */}
      {vendorModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              setBusyId('saving-vendor')
              const res = await saveVendor(vendorModal)
              setBusyId(null)
              if (res.success) {
                setVendorModal(null)
                await onRefresh()
              } else alert(res.error)
            }}
            className="bg-[var(--vibe-surface)] rounded-2xl border border-[var(--vibe-border)] p-6 w-full max-w-lg space-y-4 my-8"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-[var(--vibe-text-main)]">
                {vendorModal._id ? 'Edit Penjual UMKM' : 'Tambah Penjual UMKM'}
              </h3>
              <button
                type="button"
                onClick={() => setVendorModal(null)}
                className="p-1.5 rounded-lg bg-[var(--vibe-surface-sub)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-[var(--vibe-text-sub)] mb-1">
                  Nama Lapak UMKM *
                </label>
                <input
                  required
                  type="text"
                  value={vendorModal.name}
                  onChange={(e) =>
                    setVendorModal({ ...vendorModal, name: e.target.value })
                  }
                  className="w-full p-2.5 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[var(--vibe-text-sub)] mb-1">
                  Nomor WhatsApp *
                </label>
                <input
                  required
                  type="text"
                  value={vendorModal.phone}
                  onChange={(e) =>
                    setVendorModal({ ...vendorModal, phone: e.target.value })
                  }
                  className="w-full p-2.5 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[var(--vibe-text-sub)] mb-1">
                  PIN Login Portal (/lapak)
                </label>
                <input
                  type="text"
                  value={vendorModal.pin || ''}
                  onChange={(e) =>
                    setVendorModal({ ...vendorModal, pin: e.target.value })
                  }
                  className="w-full p-2.5 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[var(--vibe-text-sub)] mb-1">
                  Jenis Usaha
                </label>
                <select
                  value={vendorModal.businessType || 'product'}
                  onChange={(e) =>
                    setVendorModal({ ...vendorModal, businessType: e.target.value })
                  }
                  className="w-full p-2.5 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
                >
                  <option value="product">Produk Barang</option>
                  <option value="service">Jasa & Layanan</option>
                </select>
              </div>
            </div>

              <div>
                <label className="block text-xs font-bold text-[var(--vibe-text-sub)] mb-1">
                  Pedukuhan / Dusun
                </label>
                <select
                  value={vendorModal.dusun || ''}
                  onChange={(e) =>
                    setVendorModal({ ...vendorModal, dusun: e.target.value })
                  }
                  className="w-full p-2.5 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
                >
                  <option value="">-- Pilih Pedukuhan --</option>
                  {PONDOKREJO_DUSUNS.map((d) => (
                    <option key={d.name} value={d.name}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-[var(--vibe-text-sub)] mb-1">
                  Alamat Pedukuhan
                </label>
                <input
                  type="text"
                  value={vendorModal.address || ''}
                  onChange={(e) =>
                    setVendorModal({ ...vendorModal, address: e.target.value })
                  }
                  className="w-full p-2.5 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
                />
              </div>

              <div className="p-3 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-black text-[var(--vibe-text-main)] inline-flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[var(--vibe-accent-1)]" />
                    <span>Titik Lokasi Peta Pondokrejo</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (!navigator.geolocation) {
                        alert('Browser tidak mendukung deteksi GPS otomatis.')
                        return
                      }
                      navigator.geolocation.getCurrentPosition(
                        (pos) =>
                          setVendorModal({
                            ...vendorModal,
                            latitude: Number(pos.coords.latitude.toFixed(6)),
                            longitude: Number(pos.coords.longitude.toFixed(6)),
                          }),
                        () =>
                          alert(
                            'Gagal membaca GPS perangkat. Pastikan izin lokasi aktif atau gunakan tab Peta UMKM untuk klik titik langsung.'
                          ),
                        { enableHighAccuracy: true, timeout: 8000 }
                      )
                    }}
                    className="px-2.5 py-1 rounded-lg bg-white border border-[var(--vibe-border)] text-[11px] font-black text-[var(--vibe-accent-1)]"
                  >
                    Ambil GPS Perangkat
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    step="any"
                    placeholder="Latitude (-7.66...)"
                    value={vendorModal.latitude ?? ''}
                    onChange={(e) =>
                      setVendorModal({
                        ...vendorModal,
                        latitude: e.target.value,
                      })
                    }
                    className="w-full p-2 rounded-lg bg-white border border-[var(--vibe-border)] text-xs font-bold"
                  />
                  <input
                    type="number"
                    step="any"
                    placeholder="Longitude (110.30...)"
                    value={vendorModal.longitude ?? ''}
                    onChange={(e) =>
                      setVendorModal({
                        ...vendorModal,
                        longitude: e.target.value,
                      })
                    }
                    className="w-full p-2 rounded-lg bg-white border border-[var(--vibe-border)] text-xs font-bold"
                  />
                </div>
              </div>

            <div>
              <label className="block text-xs font-bold text-[var(--vibe-text-sub)] mb-1">
                Deskripsi Singkat
              </label>
              <textarea
                rows={2}
                value={vendorModal.description || ''}
                onChange={(e) =>
                  setVendorModal({ ...vendorModal, description: e.target.value })
                }
                className="w-full p-2.5 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[var(--vibe-text-sub)] mb-1">
                Logo UMKM
              </label>
              <div className="flex items-center gap-3">
                {vendorModal.logoUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={vendorModal.logoUrl}
                    alt="Logo"
                    className="w-12 h-12 rounded-xl object-cover border"
                  />
                )}
                <label className="px-3 py-2 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-xs font-black cursor-pointer inline-flex items-center gap-1.5">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploading ? 'Mengunggah...' : 'Pilih Foto Logo'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) =>
                      handleImageUpload(e, (assetId, url) =>
                        setVendorModal({
                          ...vendorModal,
                          logoAssetId: assetId,
                          logoUrl: url,
                        })
                      )
                    }
                  />
                </label>
              </div>
            </div>

            <div className="flex flex-wrap gap-4 pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-black">
                <input
                  type="checkbox"
                  checked={Boolean(vendorModal.isVerified)}
                  onChange={(e) =>
                    setVendorModal({ ...vendorModal, isVerified: e.target.checked })
                  }
                />
                <span>Terverifikasi Kalurahan</span>
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-black">
                <input
                  type="checkbox"
                  checked={Boolean(vendorModal.isOpen)}
                  onChange={(e) =>
                    setVendorModal({ ...vendorModal, isOpen: e.target.checked })
                  }
                />
                <span>Status Toko Buka</span>
              </label>
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setVendorModal(null)}
                className="flex-1 py-3 rounded-xl bg-[var(--vibe-surface-sub)] text-xs font-black"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busyId === 'saving-vendor' || uploading}
                className="flex-1 py-3 rounded-xl bg-[var(--vibe-accent-1)] text-white text-xs font-black"
              >
                {busyId === 'saving-vendor' ? 'Menyimpan...' : 'Simpan UMKM'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* COURIER MODAL */}
      {courierModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <form
            noValidate
            onSubmit={async (e) => {
              e.preventDefault()
              const cleanName = String(courierModal.name ?? '').trim()
              const cleanPhone = String(courierModal.phone ?? '').trim()
              const cleanVehicle = String(courierModal.vehicleInfo ?? '').trim()
              const cleanPlate = String(courierModal.plateNumber ?? '').trim()
              const missingFields: string[] = []
              if (!cleanName) missingFields.push('Nama Kurir')
              if (!cleanPhone) missingFields.push('Nomor WhatsApp')
              if (!cleanVehicle) missingFields.push('Jenis & Warna Kendaraan')
              if (!cleanPlate) missingFields.push('Plat Nomor')
              if (missingFields.length > 0) {
                setCourierModalError(
                  `Harap lengkapi seluruh data kurir terlebih dahulu: ${missingFields.join(', ')}.`
                )
                return
              }
              setCourierModalError(null)
              setBusyId('saving-courier')
              const res = await saveCourier({
                ...courierModal,
                name: cleanName,
                phone: cleanPhone,
                vehicleInfo: cleanVehicle,
                plateNumber: cleanPlate,
              })
              setBusyId(null)
              if (res.success) {
                setCourierModal(null)
                await onRefresh()
              } else {
                setCourierModalError(res.error || 'Gagal menyimpan data kurir.')
              }
            }}
            className="bg-[var(--vibe-surface)] rounded-2xl border border-[var(--vibe-border)] p-6 w-full max-w-md max-h-[90dvh] overflow-y-auto space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-[var(--vibe-text-main)]">
                {courierModal._id ? 'Edit Kurir Kalurahan' : 'Tambah Kurir Kalurahan'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setCourierModalError(null)
                  setCourierModal(null)
                }}
                className="p-1.5 rounded-lg bg-[var(--vibe-surface-sub)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {courierModalError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-red-700">
                {courierModalError}
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-[var(--vibe-text-sub)] mb-1">
                Nama Kurir *
              </label>
              <input
                required
                type="text"
                value={courierModal.name}
                onChange={(e) =>
                  setCourierModal({ ...courierModal, name: e.target.value })
                }
                className="w-full p-2.5 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[var(--vibe-text-sub)] mb-1">
                Nomor WhatsApp *
              </label>
              <input
                required
                type="text"
                value={courierModal.phone}
                onChange={(e) =>
                  setCourierModal({ ...courierModal, phone: e.target.value })
                }
                className="w-full p-2.5 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[var(--vibe-text-sub)] mb-1">
                Foto Profil Kurir
              </label>
              <div className="flex items-center gap-3">
                {courierModal.photoUrl && (
                  <img
                    src={courierModal.photoUrl}
                    alt="Preview"
                    className="w-12 h-12 rounded-full object-cover border border-[var(--vibe-border)]"
                  />
                )}
                <label className="cursor-pointer px-3.5 py-2 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-xs font-black inline-flex items-center gap-1.5 hover:bg-slate-200">
                  {uploading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  <span>{uploading ? 'Mengunggah...' : 'Unggah Foto Kurir'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) =>
                      handleImageUpload(e, (assetId, url) =>
                        setCourierModal((prev: any) => ({
                          ...prev,
                          photoAssetId: assetId,
                          photoUrl: url,
                        }))
                      )
                    }
                  />
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-[var(--vibe-text-sub)] mb-1">
                  Jenis &amp; Warna Kendaraan *
                </label>
                <input
                  type="text"
                  placeholder="Honda Beat Hitam"
                  value={courierModal.vehicleInfo || ''}
                  onChange={(e) =>
                    setCourierModal({ ...courierModal, vehicleInfo: e.target.value })
                  }
                  className="w-full p-2.5 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[var(--vibe-text-sub)] mb-1">
                  Plat Nomor *
                </label>
                <input
                  type="text"
                  placeholder="AB 1234 XY"
                  value={courierModal.plateNumber || ''}
                  onChange={(e) =>
                    setCourierModal({ ...courierModal, plateNumber: e.target.value })
                  }
                  className="w-full p-2.5 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold uppercase"
                />
              </div>
            </div>

              <div>
                <label className="block text-xs font-bold text-[var(--vibe-text-sub)] mb-1">
                  PIN Login Portal (/kurir)
                </label>
                <input
                  type="text"
                  value={courierModal.pin || ''}
                  onChange={(e) =>
                    setCourierModal({ ...courierModal, pin: e.target.value })
                  }
                  className="w-full p-2.5 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
                />
              </div>

              <div className="p-3 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-black text-[var(--vibe-text-main)] inline-flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[var(--vibe-accent-1)]" />
                    <span>Domisili &amp; Titik Peta Kurir</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (!navigator.geolocation) {
                        alert('Browser tidak mendukung deteksi GPS otomatis.')
                        return
                      }
                      navigator.geolocation.getCurrentPosition(
                        (pos) =>
                          setCourierModal({
                            ...courierModal,
                            latitude: Number(pos.coords.latitude.toFixed(6)),
                            longitude: Number(pos.coords.longitude.toFixed(6)),
                          }),
                        () => alert('Gagal membaca GPS perangkat.'),
                        { enableHighAccuracy: true, timeout: 8000 }
                      )
                    }}
                    className="px-2.5 py-1 rounded-lg bg-white border border-[var(--vibe-border)] text-[11px] font-black text-[var(--vibe-accent-1)]"
                  >
                    Ambil GPS Perangkat
                  </button>
                </div>
                <select
                  value={courierModal.dusun || ''}
                  onChange={(e) => {
                    const selected = e.target.value
                    const matched = PONDOKREJO_DUSUNS.find((d) => d.name === selected)
                    setCourierModal({
                      ...courierModal,
                      dusun: selected,
                      ...(matched && (!courierModal.latitude || !courierModal.longitude)
                        ? { latitude: matched.lat, longitude: matched.lng }
                        : {}),
                    })
                  }}
                  className="w-full p-2 rounded-lg bg-white border border-[var(--vibe-border)] text-xs font-bold"
                >
                  <option value="">-- Pilih Pedukuhan / Dusun --</option>
                  {PONDOKREJO_DUSUNS.map((d) => (
                    <option key={d.name} value={d.name}>
                      {d.name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  placeholder="Alamat rumah / pangkalan (RT/RW & patokan)"
                  value={courierModal.address || ''}
                  onChange={(e) =>
                    setCourierModal({ ...courierModal, address: e.target.value })
                  }
                  className="w-full p-2 rounded-lg bg-white border border-[var(--vibe-border)] text-xs font-bold"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    step="any"
                    placeholder="Latitude (-7.66...)"
                    value={courierModal.latitude ?? ''}
                    onChange={(e) =>
                      setCourierModal({
                        ...courierModal,
                        latitude: e.target.value,
                      })
                    }
                    className="w-full p-2 rounded-lg bg-white border border-[var(--vibe-border)] text-xs font-bold"
                  />
                  <input
                    type="number"
                    step="any"
                    placeholder="Longitude (110.30...)"
                    value={courierModal.longitude ?? ''}
                    onChange={(e) =>
                      setCourierModal({
                        ...courierModal,
                        longitude: e.target.value,
                      })
                    }
                    className="w-full p-2 rounded-lg bg-white border border-[var(--vibe-border)] text-xs font-bold"
                  />
                </div>
              </div>

            <label className="inline-flex items-center gap-2 text-xs font-black">
              <input
                type="checkbox"
                checked={Boolean(courierModal.isActive)}
                onChange={(e) =>
                  setCourierModal({ ...courierModal, isActive: e.target.checked })
                }
              />
              <span>Kurir Aktif Bertugas</span>
            </label>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCourierModal(null)}
                className="flex-1 py-3 rounded-xl bg-[var(--vibe-surface-sub)] text-xs font-black"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busyId === 'saving-courier'}
                className="flex-1 py-3 rounded-xl bg-[var(--vibe-accent-1)] text-white text-xs font-black"
              >
                Simpan Kurir
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CUSTOMER MODAL */}
      {customerModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              setBusyId('saving-customer')
              const res = await saveCustomer(customerModal)
              setBusyId(null)
              if (res.success) {
                setCustomerModal(null)
                await onRefresh()
              } else alert(res.error)
            }}
            className="bg-[var(--vibe-surface)] rounded-2xl border border-[var(--vibe-border)] p-6 w-full max-w-md max-h-[90dvh] overflow-y-auto space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-[var(--vibe-text-main)]">
                {customerModal._id ? 'Edit Data Warga' : 'Tambah Data Warga'}
              </h3>
              <button
                type="button"
                onClick={() => setCustomerModal(null)}
                className="p-1.5 rounded-lg bg-[var(--vibe-surface-sub)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-bold text-[var(--vibe-text-sub)] mb-1">
                Nama Lengkap *
              </label>
              <input
                required
                type="text"
                value={customerModal.name}
                onChange={(e) =>
                  setCustomerModal({ ...customerModal, name: e.target.value })
                }
                className="w-full p-2.5 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[var(--vibe-text-sub)] mb-1">
                Nomor WhatsApp *
              </label>
              <input
                required
                type="text"
                value={customerModal.phone}
                onChange={(e) =>
                  setCustomerModal({ ...customerModal, phone: e.target.value })
                }
                className="w-full p-2.5 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[var(--vibe-text-sub)] mb-1">
                Alamat Lengkap
              </label>
              <textarea
                rows={2}
                value={customerModal.address || ''}
                onChange={(e) =>
                  setCustomerModal({ ...customerModal, address: e.target.value })
                }
                className="w-full p-2.5 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[var(--vibe-text-sub)] mb-1">
                PIN Warga
              </label>
              <input
                type="text"
                value={customerModal.pin || ''}
                onChange={(e) =>
                  setCustomerModal({ ...customerModal, pin: e.target.value })
                }
                className="w-full p-2.5 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-sm font-bold"
              />
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-black">
              <input
                type="checkbox"
                checked={Boolean(customerModal.isVerified)}
                onChange={(e) =>
                  setCustomerModal({
                    ...customerModal,
                    isVerified: e.target.checked,
                  })
                }
              />
              <span>Warga Terverifikasi</span>
            </label>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCustomerModal(null)}
                className="flex-1 py-3 rounded-xl bg-[var(--vibe-surface-sub)] text-xs font-black"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busyId === 'saving-customer'}
                className="flex-1 py-3 rounded-xl bg-[var(--vibe-accent-1)] text-white text-xs font-black"
              >
                Simpan Warga
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
