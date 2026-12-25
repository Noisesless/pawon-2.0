import { getOrderForTrack } from '@/db/queries'
import { hasAssignedCourier, isCourierConfirmedForOrder } from '@/lib/courierAssigner'
import { resolveRefundDue } from '@/lib/partialCancel'
import { canBuyerCompleteOrder } from '@/lib/orderStatus'
import { notFound } from 'next/navigation'
import {
  MapPin,
  Phone,
  MessageCircle,
  User,
  Clock,
  PackageCheck,
  ChevronLeft,
  Truck,
  Package,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ChefHat,
  ThumbsUp,
  Search,
} from 'lucide-react'
import Link from 'next/link'
import CompleteOrderButton from '@/components/CompleteOrderButton'
import TrackQrisPaymentBox from '@/components/TrackQrisPaymentBox'
import OrderEtaBanner from '@/components/OrderEtaBanner'
import OrderReviewForm from '@/components/OrderReviewForm'
import TrackOrderLiveWatcher from '@/components/TrackOrderLiveWatcher'
import SoundAlertToggle from '@/components/SoundAlertToggle'
import PushNotifyToggle from '@/components/PushNotifyToggle'
import { formatDisplayTitle, formatWhatsAppNumber } from '@/lib/formatDisplay'
import RatingBadge from '@/components/RatingBadge'
import { getPublicPaymentSettings } from '@/lib/paymentSettings'

interface Props {
  params: Promise<{ orderNumber: string }>
}

const statusConfig: Record<string, { label: string; color: string; bg: string; icon: any }> = {
  pending: {
    label: 'Menunggu Verifikasi Pembayaran',
    color: 'text-yellow-700',
    bg: 'bg-yellow-50',
    icon: Clock,
  },
  processing: {
    label: 'Disiapkan Penjual',
    color: 'text-orange-700',
    bg: 'bg-orange-50',
    icon: ChefHat,
  },
  accepted: {
    label: 'Kurir Menjemput',
    color: 'text-blue-700',
    bg: 'bg-blue-50',
    icon: ThumbsUp,
  },
  shipped: {
    label: 'Diambil Kurir',
    color: 'text-indigo-700',
    bg: 'bg-indigo-50',
    icon: Package,
  },
  delivering: {
    label: 'Diantar Kurir',
    color: 'text-purple-700',
    bg: 'bg-purple-50',
    icon: Truck,
  },
  delivered: {
    label: 'Barang Sudah Diserahkan',
    color: 'text-emerald-700',
    bg: 'bg-emerald-50',
    icon: PackageCheck,
  },
  completed: {
    label: 'Pesanan Selesai',
    color: 'text-green-700',
    bg: 'bg-green-50',
    icon: CheckCircle2,
  },
  cancelled: {
    label: 'Pesanan Dibatalkan',
    color: 'text-red-700',
    bg: 'bg-red-50',
    icon: XCircle,
  },
  problem: {
    label: 'Ada Kendala Pengiriman',
    color: 'text-rose-700',
    bg: 'bg-rose-50',
    icon: AlertTriangle,
  },
}

export default async function MobileOrderDetailPage({ params }: Props) {
  const { orderNumber } = await params
  const order = await getOrderForTrack(orderNumber)

  if (!order) {
    notFound()
  }

  const isService = order.orderCategory === 'service'
  const status = statusConfig[order.status] || statusConfig.pending
  const StatusIcon = status.icon
  const showPendingQrisBox =
    order.paymentMethod === 'qris' &&
    !['paid', 'refund_pending', 'refunded'].includes(order.paymentStatus) &&
    order.status !== 'cancelled'
  const qrisSettingsRes = await getPublicPaymentSettings()
  const qrisConfig = qrisSettingsRes?.data
  const supportAdminWaDigits = formatWhatsAppNumber(qrisConfig?.supportAdminPhone)

  const reviewVendorMap = new Map<string, { vendorId: string; vendorName: string }>()
  if (order.serviceItem?.vendor?._id) {
    reviewVendorMap.set(order.serviceItem.vendor._id, {
      vendorId: order.serviceItem.vendor._id,
      vendorName: order.serviceItem.vendor.name || 'Penyedia Jasa',
    })
  }
  for (const it of order.items || []) {
    if (it?.product?.vendor?._id) {
      reviewVendorMap.set(it.product.vendor._id, {
        vendorId: it.product.vendor._id,
        vendorName: it.product.vendor.name || it.vendorNameSnapshot || 'Toko UMKM',
      })
    }
  }
  const reviewVendors = Array.from(reviewVendorMap.values())

  return (
    <div className="flex flex-col min-h-screen bg-white">
      <header className="sticky top-0 bg-white/80 backdrop-blur-md z-40 border-b border-slate-100 p-4 flex items-center gap-4">
        <Link
          href="/track"
          className="p-2 rounded-xl bg-slate-50 text-slate-900 active:scale-90 transition-all"
        >
          <ChevronLeft className="w-6 h-6" />
        </Link>
        <h1 className="text-lg font-black text-slate-900">Detail Pesanan</h1>
      </header>

      <main className="p-6 pb-24">
        {/* Status Badge */}
        <div
          className={`${status.bg} ${status.color} p-6 rounded-[2rem] mb-8 flex items-center gap-4`}
        >
          <div className="bg-white/70 p-3 rounded-2xl">
            <StatusIcon className="w-8 h-8" />
          </div>
          <div>
            <p className="text-[10px] font-black uppercase tracking-widest opacity-70">
              Status Saat Ini
            </p>
            <h2 className="text-xl font-black">{status.label}</h2>
            {order.autoResolutionReason && (
              <p className="text-xs font-bold opacity-80 mt-1">{order.autoResolutionReason}</p>
            )}
          </div>
        </div>

        {!['completed', 'cancelled'].includes(order.status) && (
          <div className="mb-4 flex flex-wrap items-center justify-end gap-2">
            <TrackOrderLiveWatcher
              orderNumber={order.orderNumber}
              initialStatus={order.status}
              initialPaymentStatus={order.paymentStatus}
            />
            <SoundAlertToggle scope="buyer" compact />
            <PushNotifyToggle role="buyer" subjectId={order.orderNumber} compact />
          </div>
        )}
        <OrderEtaBanner compact order={order} />

        {showPendingQrisBox && qrisConfig && (
          <TrackQrisPaymentBox
            compact
            orderNumber={order.orderNumber}
            amount={order.totalAmount}
            createdAt={order._createdAt}
            timeoutMinutes={qrisConfig.qrisTimeoutMinutes ?? 20}
            merchantName={qrisConfig.qrisMerchantName}
            nmid={qrisConfig.qrisNmid}
            staticPayload={qrisConfig.qrisStaticPayload}
            adminPhone={qrisConfig.qrisAdminPhone}
            initialClaimedAt={order.qrisClaimedAt ?? null}
            initialClaimCount={order.qrisClaimCount ?? 0}
          />
        )}

        {order.paymentMethod === 'qris' &&
          (order.paymentStatus === 'refund_pending' ||
            (order.status === 'cancelled' && order.paymentStatus === 'paid')) && (
            <div className="mb-6 rounded-[2rem] border border-purple-200 bg-purple-50 p-5 text-purple-900 space-y-1">
              <p className="text-xs font-black">Pengembalian Dana (Refund QRIS) Diproses</p>
              <p className="text-xs font-bold leading-relaxed">
                Dana QRIS Rp{Number(resolveRefundDue(order)).toLocaleString('id-ID')} sudah masuk,
                tetapi pesanan dibatalkan
                {order.cancellationReason ? ` (${order.cancellationReason})` : ''}. Admin PAWON
                akan segera memproses refund Anda.
              </p>
            </div>
          )}

        {order.paymentMethod === 'qris' && order.paymentStatus === 'refunded' && (
          <div className="mb-6 rounded-[2rem] border border-green-200 bg-green-50 p-5 text-green-900 space-y-1">
            <p className="text-xs font-black">Dana QRIS Sudah Direfund</p>
            <p className="text-xs font-bold leading-relaxed">
              Dana Rp{Number(resolveRefundDue(order)).toLocaleString('id-ID')} telah dikembalikan
              oleh Admin PAWON{order.refundNote ? ` (${order.refundNote})` : ''}.
            </p>
          </div>
        )}

        {/* Order Info */}
        <div className="space-y-8">
          <div>
            <h3 className="text-xs font-black uppercase tracking-[0.2em] text-slate-400 mb-2">
              Nomor Pesanan
            </h3>
            <p className="text-2xl font-black text-slate-900 font-mono tracking-tighter">
              {order.orderNumber}
            </p>
          </div>

          <div className="bg-slate-50 rounded-[2.5rem] p-6 space-y-6">
            <div className="flex gap-4">
              <div className="bg-white p-2 h-fit rounded-xl">
                <User className="w-5 h-5 text-slate-400" />
              </div>
              <div>
                <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1">
                  Penerima
                </p>
                <p className="font-black text-slate-900">{order.customerName}</p>
              </div>
            </div>

            <div className="flex gap-4">
              <div className="bg-white p-2 h-fit rounded-xl">
                <MapPin className="w-5 h-5 text-slate-400" />
              </div>
              <div>
                <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1">
                  Alamat Antar
                </p>
                <p className="font-bold text-slate-700 text-sm">{order.deliveryAddress}</p>
              </div>
            </div>
          </div>

          {/* Items */}
          <div>
            <h3 className="text-xs font-black uppercase tracking-[0.2em] text-slate-400 mb-4">
              Daftar {isService ? 'Layanan' : 'Produk'}
            </h3>
            <div className="space-y-4">
              {isService && (order.serviceItem || order.serviceNameSnapshot) ? (
                <div className="flex justify-between items-center bg-white p-4 rounded-2xl border border-slate-100 shadow-sm">
                  <span className="font-bold text-slate-700 text-sm">
                    {order.serviceItem?.name || order.serviceNameSnapshot || 'Layanan Jasa'}
                  </span>
                  <span className="font-black text-slate-900 text-sm">
                    Rp{order.totalAmount.toLocaleString('id-ID')}
                  </span>
                </div>
              ) : (
                (order.items || []).map((item: any, idx: number) => (
                  <div
                    key={item._key || idx}
                    className="flex justify-between items-center bg-white p-4 rounded-2xl border border-slate-100 shadow-sm"
                  >
                    <div className="flex items-center gap-3">
                      <span className="bg-slate-100 text-slate-900 w-8 h-8 rounded-lg flex items-center justify-center font-black text-xs shrink-0">
                        {item.quantity}x
                      </span>
                      <div>
                        <span className="font-bold text-slate-700 text-sm block">
                          {item.product?.name || item.productNameSnapshot || 'Produk'}
                        </span>
                        {item.note && (
                          <span className="text-[11px] font-semibold text-amber-700 block mt-0.5">
                            Catatan: {item.note}
                          </span>
                        )}
                      </div>
                    </div>
                    <span className="font-black text-slate-900 text-sm">
                      Rp{((item.price || 0) * (item.quantity || 1)).toLocaleString('id-ID')}
                    </span>
                  </div>
                ))
              )}

              <div className="space-y-2 px-2">
                <div className="flex justify-between items-center text-[10px] font-black uppercase tracking-widest text-slate-400">
                  <span>Subtotal</span>
                  <span>
                    Rp{(order.totalAmount - (order.shippingFee || 0)).toLocaleString('id-ID')}
                  </span>
                </div>
                {!isService && order.shippingFee ? (
                  <div className="flex justify-between items-center text-[10px] font-black uppercase tracking-widest text-slate-400">
                    <span>Ongkos Kirim</span>
                    <span>Rp{order.shippingFee.toLocaleString('id-ID')}</span>
                  </div>
                ) : null}
              </div>

              <div className="flex justify-between items-center p-4 bg-green-50 rounded-2xl border border-green-100">
                <span className="font-black text-green-800">
                  {order.paymentMethod === 'qris'
                    ? order.paymentStatus === 'paid'
                      ? 'Total QRIS (Lunas)'
                      : order.paymentStatus === 'refund_pending'
                        ? 'Total QRIS (Menunggu Refund)'
                        : order.paymentStatus === 'refunded'
                          ? 'Total QRIS (Sudah Direfund)'
                          : 'Total QRIS (Menunggu Verifikasi)'
                    : 'Total COD'}
                </span>
                <span className="text-xl font-black text-red-700">
                  Rp{order.totalAmount.toLocaleString('id-ID')}
                </span>
              </div>
            </div>
          </div>

          {/* Courier Info */}
          {!isService && hasAssignedCourier(order) ? (
            (() => {
              const courierConfirmed = isCourierConfirmedForOrder(order)
              return (
                <div className="bg-slate-900 rounded-[2.5rem] p-8 text-white relative overflow-hidden">
                  <div className="relative z-10">
                    <h4
                      className={`text-xs font-black uppercase tracking-[0.2em] mb-4 ${
                        courierConfirmed ? 'text-green-400' : 'text-amber-300'
                      }`}
                    >
                      {courierConfirmed
                        ? 'Kurir yang Bertugas'
                        : 'Kurir Giliran (Menunggu Konfirmasi)'}
                    </h4>
                    <div className="flex items-center gap-4 mb-6">
                      {order.courier.photoUrl ? (
                        <img
                          src={order.courier.photoUrl}
                          alt={order.courier.name}
                          className="w-14 h-14 rounded-2xl object-cover border border-white/20 flex-shrink-0"
                        />
                      ) : (
                        <div className="bg-white/20 p-3 rounded-2xl flex-shrink-0">
                          <Truck className="w-6 h-6 text-white" />
                        </div>
                      )}
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-black text-lg">{formatDisplayTitle(order.courier.name)}</p>
                          <RatingBadge
                            compact
                            avg={order.courier.ratingAvg}
                            count={order.courier.ratingCount}
                          />
                        </div>
                        <p className="text-slate-300 text-xs font-bold">
                          {[order.courier.vehicleInfo, order.courier.plateNumber]
                            .filter(Boolean)
                            .join(' • ') || 'Kurir Kalurahan Pondokrejo'}
                        </p>
                      </div>
                    </div>
                    {courierConfirmed && formatWhatsAppNumber(order.courier.phone) ? (
                      <a
                        href={`https://wa.me/${formatWhatsAppNumber(order.courier.phone)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 bg-green-600 text-white font-black px-6 py-3 rounded-xl text-sm active:scale-95 transition-all"
                      >
                        <Phone className="w-4 h-4" />
                        Hubungi Kurir
                      </a>
                    ) : (
                      !courierConfirmed && (
                        <p className="text-xs font-bold text-amber-200/90">
                          Nomor kurir muncul setelah kurir menerima pesanan.
                        </p>
                      )
                    )}
                  </div>
                  <div className="absolute top-0 right-0 w-32 h-32 bg-green-500/10 blur-2xl rounded-full -mr-16 -mt-16" />
                </div>
              )
            })()
          ) : (
            !isService &&
            ['processing', 'shipped', 'accepted'].includes(order.status) && (
              <div className="bg-amber-50 rounded-[2rem] p-6 border border-amber-100 flex items-start gap-4">
                <div className="bg-amber-100 p-3 rounded-2xl text-amber-700 flex-shrink-0">
                  <Search className="w-5 h-5" />
                </div>
                <div>
                  <p className="font-black text-slate-900 text-sm">Menunggu Penugasan Kurir</p>
                  <p className="text-xs text-slate-600 font-medium mt-1 leading-relaxed">
                    Sistem sedang mencarikan kurir aktif terdekat untuk pesanan Anda.
                  </p>
                </div>
              </div>
            )
          )}

          {canBuyerCompleteOrder({
            status: order.status,
            orderCategory: order.orderCategory,
          }) ? (
            <CompleteOrderButton orderId={order._id} isService={isService} />
          ) : (
            !isService &&
            ['processing', 'accepted', 'shipped'].includes(order.status) && (
              <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs font-bold text-slate-600 leading-relaxed">
                {hasAssignedCourier(order)
                  ? 'Pesanan sedang diproses. Tombol konfirmasi selesai aktif saat kurir mulai mengantar.'
                  : 'Pesanan sedang disiapkan dan menunggu penugasan kurir. Konfirmasi selesai aktif saat pesanan diantar.'}
              </div>
            )
          )}

          {order.status === 'completed' && (
            <OrderReviewForm
              compact
              orderNumber={order.orderNumber}
              vendors={reviewVendors}
              courier={
                !isService && order.courier?._id
                  ? { _id: order.courier._id, name: order.courier.name }
                  : null
              }
              hasSubmittedReview={Boolean(order.hasSubmittedReview)}
            />
          )}

          {!showPendingQrisBox && supportAdminWaDigits && (
            <div className="rounded-[2rem] border border-slate-200 bg-slate-50 p-5 flex items-center justify-between gap-3">
              <p className="text-xs font-bold text-slate-600 leading-snug">
                Butuh bantuan terkait pesanan ini?
              </p>
              <a
                href={`https://wa.me/${supportAdminWaDigits}?text=${encodeURIComponent(`Halo Admin PAWON, saya butuh bantuan untuk pesanan ${order.orderNumber} (status: ${status.label}).`)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-green-600 px-4 py-2.5 text-xs font-black text-white active:scale-95 transition-all"
              >
                <MessageCircle className="w-4 h-4" />
                Chat Admin
              </a>
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
