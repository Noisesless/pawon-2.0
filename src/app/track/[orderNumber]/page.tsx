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
  Briefcase,
  Package,
  Truck,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Check,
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
import { formatDisplayTitle, formatWhatsAppNumber, formatWibDateTime } from '@/lib/formatDisplay'
import RatingBadge from '@/components/RatingBadge'
import { getPublicPaymentSettings } from '@/lib/paymentSettings'

interface Props {
  params: Promise<{ orderNumber: string }>
}

const productStatusConfig: Record<
  string,
  { label: string; color: string; bg: string; icon: any }
> = {
  pending: {
    label: 'Menunggu Verifikasi Pembayaran',
    color: 'text-yellow-700',
    bg: 'bg-yellow-50',
    icon: Clock,
  },
  processing: {
    label: 'Sedang Disiapkan Penjual',
    color: 'text-orange-700',
    bg: 'bg-orange-50',
    icon: ChefHat,
  },
  accepted: {
    label: 'Kurir Menjemput ke Penjual',
    color: 'text-blue-700',
    bg: 'bg-blue-50',
    icon: ThumbsUp,
  },
  shipped: {
    label: 'Barang Diambil Kurir',
    color: 'text-indigo-700',
    bg: 'bg-indigo-50',
    icon: Package,
  },
  delivering: {
    label: 'Kurir Menuju Alamat Anda',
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

const serviceStatusConfig: Record<
  string,
  { label: string; color: string; bg: string; icon: any }
> = {
  pending: {
    label: 'Menunggu Penjual',
    color: 'text-yellow-700',
    bg: 'bg-yellow-50',
    icon: Clock,
  },
  accepted: {
    label: 'Penjual Sanggup',
    color: 'text-blue-700',
    bg: 'bg-blue-50',
    icon: ThumbsUp,
  },
  delivering: {
    label: 'Penjual Menuju Lokasi / Bekerja',
    color: 'text-purple-700',
    bg: 'bg-purple-50',
    icon: Briefcase,
  },
  delivered: {
    label: 'Pengerjaan Selesai',
    color: 'text-emerald-700',
    bg: 'bg-emerald-50',
    icon: PackageCheck,
  },
  completed: {
    label: 'Layanan Selesai',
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
    label: 'Ada Kendala',
    color: 'text-rose-700',
    bg: 'bg-rose-50',
    icon: AlertTriangle,
  },
}

export default async function OrderResultPage({ params }: Props) {
  const { orderNumber } = await params
  const order = await getOrderForTrack(orderNumber)

  if (!order) {
    notFound()
  }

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

  const isService = order.orderCategory === 'service'
  const config = isService ? serviceStatusConfig : productStatusConfig
  const currentStatus = config[order.status] || {
    label: order.status,
    color: 'text-gray-700',
    bg: 'bg-gray-50',
    icon: Clock,
  }
  const BannerIcon = currentStatus.icon

  const timelineSequence = isService
    ? ['pending', 'accepted', 'delivering', 'delivered', 'completed']
    : ['pending', 'processing', 'accepted', 'shipped', 'delivering', 'delivered', 'completed']
  const currentIndex = timelineSequence.indexOf(order.status)
  const visibleTimeline = timelineSequence
    .filter((_, idx) => currentIndex !== -1 && idx <= currentIndex)
    .reverse()

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="max-w-3xl mx-auto">
        <Link href="/track" className="text-red-700 font-bold mb-6 inline-block hover:underline">
          &larr; Kembali ke Pelacakan
        </Link>

        <div className="bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden">
          {/* Status Banner */}
          <div className={`p-10 ${currentStatus.bg} border-b text-center`}>
            <div className={`inline-flex p-4 rounded-2xl bg-white/80 mb-4 ${currentStatus.color}`}>
              <BannerIcon className="w-10 h-10" />
            </div>
            <p className="text-sm font-bold opacity-70 uppercase tracking-widest mb-1">
              Status {isService ? 'Layanan' : 'Pesanan'} {order.orderNumber}
            </p>
            <h1 className={`text-3xl font-black ${currentStatus.color}`}>{currentStatus.label}</h1>
            {order.autoResolutionReason && (
              <p className="text-xs font-bold text-slate-500 mt-2">{order.autoResolutionReason}</p>
            )}
          </div>

          <div className="p-8">
            {!['completed', 'cancelled'].includes(order.status) && (
              <div className="mb-6 flex flex-wrap items-center justify-end gap-2">
                <TrackOrderLiveWatcher
                  orderNumber={order.orderNumber}
                  initialStatus={order.status}
                  initialPaymentStatus={order.paymentStatus}
                />
                <SoundAlertToggle scope="buyer" compact />
                <PushNotifyToggle role="buyer" subjectId={order.orderNumber} compact />
              </div>
            )}
            <OrderEtaBanner order={order} />

            {showPendingQrisBox && qrisConfig && (
              <TrackQrisPaymentBox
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
                <div className="mb-8 rounded-2xl border border-purple-200 bg-purple-50 p-5 text-purple-900 space-y-1.5">
                  <p className="text-sm font-black">
                    Pengembalian Dana (Refund QRIS) Sedang Diproses
                  </p>
                  <p className="text-xs font-bold leading-relaxed">
                    Pembayaran QRIS sebesar Rp{Number(resolveRefundDue(order)).toLocaleString('id-ID')}{' '}
                    sudah tercatat masuk, namun pesanan dibatalkan
                    {order.cancellationReason ? ` (${order.cancellationReason})` : ''}. Admin
                    PAWON Pondokrejo akan segera mengembalikan dana Anda.
                  </p>
                </div>
              )}

            {order.paymentMethod === 'qris' && order.paymentStatus === 'refunded' && (
              <div className="mb-8 rounded-2xl border border-green-200 bg-green-50 p-5 text-green-900 space-y-1">
                <p className="text-sm font-black">Dana QRIS Sudah Direfund</p>
                <p className="text-xs font-bold leading-relaxed">
                  Dana sebesar Rp{Number(resolveRefundDue(order)).toLocaleString('id-ID')} telah
                  dikembalikan oleh Admin PAWON Pondokrejo
                  {order.refundNote ? ` (${order.refundNote})` : ''}.
                </p>
              </div>
            )}

            {/* Real-time Timeline */}
            {visibleTimeline.length > 0 && (
              <div className="mb-12">
                <h3 className="text-sm font-black text-slate-400 uppercase tracking-widest mb-8">
                  Riwayat {isService ? 'Layanan' : 'Perjalanan'}
                </h3>
                <div className="space-y-8">
                  {visibleTimeline.map((statusKey, idx) => {
                    const stepMeta = config[statusKey]
                    const StepIcon = stepMeta?.icon || Clock
                    return (
                      <div key={statusKey} className="flex gap-4 items-start relative">
                        <div
                          className={`w-10 h-10 rounded-2xl flex items-center justify-center flex-shrink-0 z-10 ${idx === 0 ? 'bg-green-600 text-white' : 'bg-slate-100 text-slate-400'}`}
                        >
                          {idx === 0 ? (
                            <Check className="w-5 h-5" />
                          ) : (
                            <StepIcon className="w-5 h-5" />
                          )}
                        </div>
                        {idx < visibleTimeline.length - 1 && (
                          <div className="absolute left-5 top-10 bottom-[-2rem] w-0.5 bg-slate-100" />
                        )}
                        <div>
                          <p
                            className={`font-black ${idx === 0 ? 'text-slate-900 text-lg' : 'text-slate-400'}`}
                          >
                            {stepMeta?.label || statusKey}
                          </p>
                          {idx === 0 && (
                            <p className="text-xs font-bold text-green-600 uppercase tracking-widest">
                              Update Terbaru
                            </p>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-8 mb-12 bg-slate-50 p-6 rounded-[2.5rem]">
              <div className="space-y-6">
                <div>
                  <h3 className="text-sm font-bold text-gray-400 uppercase tracking-wider mb-3 flex items-center gap-2">
                    <User className="w-4 h-4" /> Informasi Pelanggan
                  </h3>
                  <p className="font-bold text-lg">{order.customerName}</p>
                  <p className="text-gray-600 flex items-center gap-2 mt-1">
                    <Phone className="w-4 h-4" /> {order.customerPhone}
                  </p>
                </div>

                <div>
                  <h3 className="text-sm font-bold text-gray-400 uppercase tracking-wider mb-3 flex items-center gap-2">
                    <MapPin className="w-4 h-4" /> Alamat {isService ? 'Layanan' : 'Pengiriman'}
                  </h3>
                  <p className="text-gray-600">{order.deliveryAddress}</p>
                </div>
              </div>

              <div className="space-y-6">
                <div>
                  <h3 className="text-sm font-bold text-gray-400 uppercase tracking-wider mb-3 flex items-center gap-2">
                    <Clock className="w-4 h-4" /> Waktu Pesanan
                  </h3>
                  <p className="text-gray-600">
                    {formatWibDateTime(order._createdAt, { dateStyle: 'long', timeStyle: 'short' })}
                  </p>
                </div>

                {isService && order.serviceDate && (
                  <div>
                    <h3 className="text-sm font-bold text-purple-600 uppercase tracking-wider mb-3 flex items-center gap-2">
                      <Clock className="w-4 h-4" /> Jadwal Kedatangan
                    </h3>
                    <p className="font-black text-slate-800 text-lg">
                      {formatWibDateTime(order.serviceDate, { dateStyle: 'full', timeStyle: 'short' })}
                    </p>
                  </div>
                )}

                {!isService && hasAssignedCourier(order) ? (
                  (() => {
                    const courierConfirmed = isCourierConfirmedForOrder(order)
                    return (
                      <div
                        className={`p-4 rounded-2xl border flex items-center gap-3.5 ${
                          courierConfirmed
                            ? 'bg-green-50 border-green-100'
                            : 'bg-amber-50 border-amber-200'
                        }`}
                      >
                        {order.courier.photoUrl ? (
                          <img
                            src={order.courier.photoUrl}
                            alt={order.courier.name}
                            className="w-14 h-14 rounded-2xl object-cover border border-slate-200 flex-shrink-0"
                          />
                        ) : (
                          <div
                            className={`w-14 h-14 rounded-2xl flex items-center justify-center flex-shrink-0 ${
                              courierConfirmed
                                ? 'bg-green-100 text-green-700'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            <PackageCheck className="w-6 h-6" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <h3
                            className={`text-xs font-bold uppercase tracking-wider mb-1 ${
                              courierConfirmed ? 'text-green-700' : 'text-amber-800'
                            }`}
                          >
                            {courierConfirmed
                              ? 'Kurir yang Bertugas'
                              : 'Kurir Giliran (Menunggu Konfirmasi)'}
                          </h3>
                          <div className="flex flex-wrap items-center gap-2">
                            <p
                              className={`font-black ${
                                courierConfirmed ? 'text-green-900' : 'text-amber-950'
                              }`}
                            >
                              {formatDisplayTitle(order.courier.name)}
                            </p>
                            <RatingBadge
                              compact
                              avg={order.courier.ratingAvg}
                              count={order.courier.ratingCount}
                            />
                          </div>
                          {(order.courier.vehicleInfo || order.courier.plateNumber) && (
                            <p
                              className={`text-xs font-bold mt-0.5 ${
                                courierConfirmed ? 'text-green-800' : 'text-amber-800'
                              }`}
                            >
                              {[order.courier.vehicleInfo, order.courier.plateNumber]
                                .filter(Boolean)
                                .join(' • ')}
                            </p>
                          )}
                          {courierConfirmed && formatWhatsAppNumber(order.courier.phone) ? (
                            <a
                              href={`https://wa.me/${formatWhatsAppNumber(order.courier.phone)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs font-black hover:underline inline-block mt-1 text-green-600"
                            >
                              Hubungi Kurir (WA)
                            </a>
                          ) : (
                            !courierConfirmed && (
                              <p className="text-[11px] font-bold text-amber-800/80 mt-1">
                                Nomor kurir muncul setelah kurir menerima pesanan.
                              </p>
                            )
                          )}
                        </div>
                      </div>
                    )
                  })()
                ) : (
                  !isService &&
                  ['processing', 'shipped', 'accepted'].includes(order.status) && (
                    <div className="bg-amber-50 p-4 rounded-2xl border border-amber-100">
                      <h3 className="text-xs font-bold text-amber-800 uppercase tracking-wider mb-1.5 flex items-center gap-2">
                        <Search className="w-4 h-4" /> Menunggu Penugasan Kurir
                      </h3>
                      <p className="text-xs font-medium text-amber-700 leading-relaxed">
                        Sistem sedang mencarikan kurir aktif terdekat untuk mengantarkan pesanan Anda.
                      </p>
                    </div>
                  )
                )}
              </div>
            </div>

            {/* Item Table */}
            <div>
              <h3 className="text-sm font-bold text-gray-400 uppercase tracking-wider mb-4">
                Rincian {isService ? 'Layanan' : 'Barang'}
              </h3>

              {isService && (order.serviceItem || order.serviceNameSnapshot) ? (
                <div className="space-y-4">
                  <div className="flex justify-between items-center border-b pb-4 last:border-0">
                    <div className="flex gap-4 items-center">
                      <div className="bg-purple-100 w-12 h-12 rounded-xl flex items-center justify-center font-bold text-purple-600">
                        <Briefcase className="w-6 h-6" />
                      </div>
                      <div>
                        <p className="font-bold text-gray-800">
                          {order.serviceItem?.name || order.serviceNameSnapshot || 'Layanan Jasa'}
                        </p>
                        <p className="text-xs text-gray-500 uppercase tracking-widest">
                          {order.serviceItem?.priceType === 'fixed'
                            ? 'Harga Pas'
                            : order.serviceItem?.priceType === 'hourly'
                              ? 'Per Jam'
                              : 'Mulai Dari'}
                        </p>
                      </div>
                    </div>
                    <p className="font-bold text-gray-900">
                      Rp {order.totalAmount.toLocaleString('id-ID')}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {order.items?.map((item: any, i: number) => (
                    <div
                      key={i}
                      className="flex justify-between items-center border-b pb-4 last:border-0"
                    >
                      <div className="flex gap-4 items-center">
                        <div className="bg-gray-100 w-12 h-12 rounded-lg flex items-center justify-center font-bold text-gray-400">
                          {item.quantity}x
                        </div>
                        <div>
                          <p className="font-bold text-gray-800">
                            {item.product?.name || item.productNameSnapshot || 'Produk'}
                          </p>
                          <p className="text-xs text-gray-500">
                            @ Rp {item.price?.toLocaleString('id-ID')}
                          </p>
                          {item.note && (
                            <p className="text-xs font-semibold text-amber-700 mt-1">
                              Catatan: {item.note}
                            </p>
                          )}
                        </div>
                      </div>
                      <p className="font-bold text-gray-900">
                        Rp {(item.price * item.quantity).toLocaleString('id-ID')}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              <div className="mt-8 pt-8 border-t space-y-2">
                <div className="flex justify-between items-center text-sm font-bold text-gray-400">
                  <span>Subtotal {isService ? 'Jasa' : 'Barang'}</span>
                  <span>
                    Rp {(order.totalAmount - (order.shippingFee || 0)).toLocaleString('id-ID')}
                  </span>
                </div>
                {!isService && order.shippingFee && (
                  <div className="flex justify-between items-center text-sm font-bold text-gray-400">
                    <span>Ongkos Kirim</span>
                    <span>Rp {order.shippingFee.toLocaleString('id-ID')}</span>
                  </div>
                )}
              </div>

              <div className="mt-4 pt-4 border-t flex justify-between items-center">
                <span className="text-xl font-bold text-gray-500">
                  {order.paymentMethod === 'qris'
                    ? order.paymentStatus === 'paid'
                      ? 'Total QRIS (Lunas)'
                      : order.paymentStatus === 'refund_pending'
                        ? 'Total QRIS (Menunggu Refund)'
                        : order.paymentStatus === 'refunded'
                          ? 'Total QRIS (Sudah Direfund)'
                          : 'Total QRIS (Menunggu Verifikasi)'
                    : isService
                      ? 'Total Tagihan (Estimasi)'
                      : 'Total COD'}
                </span>
                <span className="text-3xl font-black text-red-700">
                  Rp {order.totalAmount.toLocaleString('id-ID')}
                </span>
              </div>
              {isService && (
                <p className="text-xs text-slate-400 font-bold mt-2 text-right">
                  *Total tagihan sebenarnya dapat berubah sesuai kesepakatan akhir dengan penjual jasa.
                </p>
              )}

              {canBuyerCompleteOrder({
                status: order.status,
                orderCategory: order.orderCategory,
              }) ? (
                <CompleteOrderButton orderId={order._id} isService={isService} />
              ) : (
                !isService &&
                ['processing', 'accepted', 'shipped'].includes(order.status) && (
                  <div className="mt-6 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs font-bold text-slate-600 leading-relaxed">
                    {hasAssignedCourier(order)
                      ? 'Pesanan sedang diproses. Tombol konfirmasi selesai akan aktif saat kurir mulai mengantar ke alamat Anda.'
                      : 'Pesanan sedang disiapkan penjual dan menunggu penugasan kurir. Tombol konfirmasi selesai akan aktif saat pesanan diantar.'}
                  </div>
                )
              )}

              {order.status === 'completed' && (
                <OrderReviewForm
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
                <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                  <p className="text-xs font-bold text-slate-600">
                    Butuh bantuan terkait pesanan ini?
                  </p>
                  <a
                    href={`https://wa.me/${supportAdminWaDigits}?text=${encodeURIComponent(`Halo Admin PAWON, saya butuh bantuan untuk pesanan ${order.orderNumber} (status: ${currentStatus.label}).`)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-green-600 px-3.5 py-2 text-xs font-black text-white hover:bg-green-700 transition-colors"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    Chat Admin PAWON
                  </a>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
