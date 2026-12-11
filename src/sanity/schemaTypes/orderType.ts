import { defineField, defineType } from 'sanity'
import { BasketIcon } from '@sanity/icons'

export const orderType = defineType({
  name: 'order',
  title: 'Pesanan',
  type: 'document',
  liveEdit: true,
  icon: BasketIcon,
  fields: [
    defineField({
      name: 'orderNumber',
      type: 'string',
      readOnly: true,
    }),
    defineField({
      name: 'customerName',
      type: 'string',
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: 'customerPhone',
      type: 'string',
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: 'deliveryAddress',
      type: 'text',
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: 'customer',
      title: 'Profil Warga (Pembeli)',
      type: 'reference',
      to: [{ type: 'customer' }],
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: 'orderCategory',
      title: 'Kategori Pesanan',
      type: 'string',
      options: {
        list: [
          { title: 'Produk Barang', value: 'product' },
          { title: 'Pemesanan Jasa', value: 'service' },
        ],
      },
      initialValue: 'product',
    }),
    defineField({
      name: 'serviceItem',
      title: 'Layanan Jasa yang Dipesan',
      type: 'reference',
      to: [{ type: 'service' }],
      hidden: ({ document }) => document?.orderCategory !== 'service',
    }),
    defineField({
      name: 'serviceDate',
      title: 'Jadwal Pelaksanaan Jasa',
      type: 'datetime',
      hidden: ({ document }) => document?.orderCategory !== 'service',
    }),
    defineField({
      name: 'items',
      type: 'array',
      hidden: ({ document }) => document?.orderCategory === 'service',
      of: [
        {
          type: 'object',
          fields: [
            defineField({ name: 'product', type: 'reference', to: [{ type: 'product' }] }),
            defineField({ name: 'quantity', type: 'number' }),
            defineField({ name: 'price', type: 'number', title: 'Harga saat dibeli' }),
            defineField({ name: 'note', type: 'string', title: 'Catatan Pembeli per Item' }),
            defineField({ name: 'cancelledAt', type: 'datetime', title: 'Waktu Dibatalkan' }),
            defineField({ name: 'cancelledBy', type: 'string', title: 'Dibatalkan Oleh' }),
            defineField({ name: 'cancelReason', type: 'string', title: 'Alasan Batal Item' }),
          ],
          preview: {
            select: {
              productName: 'product.name',
              quantity: 'quantity',
              media: 'product.image',
            },
            prepare({ productName, quantity, media }) {
              return {
                title: `${productName || 'Produk Tidak Terdaftar'}`,
                subtitle: `Jumlah: ${quantity || 0}`,
                media,
              }
            },
          },
        },
      ],
    }),
    defineField({
      name: 'totalAmount',
      title: 'Total Pembayaran',
      type: 'number',
    }),
    defineField({
      name: 'shippingFee',
      title: 'Ongkos Kirim',
      type: 'number',
      hidden: ({ document }) => document?.orderCategory === 'service',
    }),
    defineField({
      name: 'paymentMethod',
      title: 'Metode Pembayaran',
      type: 'string',
      options: {
        list: [
          { title: 'Bayar di Tempat (COD)', value: 'cod' },
          { title: 'QRIS', value: 'qris' },
        ],
      },
      initialValue: 'cod',
    }),
    defineField({
      name: 'paymentStatus',
      title: 'Status Pembayaran',
      type: 'string',
      options: {
        list: [
          { title: 'Belum Dibayar', value: 'unpaid' },
          { title: 'Sudah Dibayar', value: 'paid' },
          { title: 'Perlu Refund', value: 'refund_pending' },
          { title: 'Sudah Direfund', value: 'refunded' },
        ],
      },
      initialValue: 'unpaid',
      hidden: ({ document }) => document?.paymentMethod === 'cod',
    }),
    defineField({
      name: 'status',
      type: 'string',
      title: 'Status Pesanan',
      options: {
        list: [
          { title: 'Menunggu Konfirmasi', value: 'pending' },
          { title: 'Sedang Diproses / Disanggupi', value: 'accepted' },
          { title: 'Diproses Penjual (Barang)', value: 'processing' },
          { title: 'Diserahkan ke Kurir (Barang)', value: 'shipped' },
          { title: 'Dalam Perjalanan / Proses Jasa', value: 'delivering' },
          { title: 'Telah Sampai (Menunggu Konfirmasi Pembeli)', value: 'delivered' },
          { title: 'Selesai', value: 'completed' },
          { title: 'Dibatalkan', value: 'cancelled' },
          { title: 'Ada Masalah', value: 'problem' },
        ],
      },
      initialValue: 'pending',
    }),
    defineField({
      name: 'courier',
      title: 'Kurir yang Bertugas',
      type: 'reference',
      to: [{ type: 'courier' }],
      hidden: ({ document }) => document?.orderCategory === 'service',
    }),
    defineField({
      name: 'courierNotes',
      title: 'Catatan Khusus untuk Kurir',
      type: 'text',
      rows: 3,
      description: 'Instruksi tambahan dari Admin (misal: Barang pecah belah, titipkan ke tetangga jika tidak ada orang, dll).',
      hidden: ({ document }) => document?.orderCategory === 'service',
    }),
    defineField({
      name: 'vendorId_for_query_only',
      title: 'Vendor ID (Query Purpose)',
      type: 'string',
      hidden: true,
    }),
    defineField({
      name: 'autoResolutionReason',
      title: 'Catatan Penutupan SOP Otomatis',
      type: 'string',
      readOnly: true,
    }),
    defineField({
      name: 'courierOfferedAt',
      title: 'Waktu Penawaran ke Kurir Saat Ini',
      type: 'datetime',
      readOnly: true,
    }),
    defineField({
      name: 'rejectedCourierIds',
      title: 'Daftar Kurir yang Melewati / Menolak',
      type: 'array',
      of: [{ type: 'string' }],
      readOnly: true,
    }),
    defineField({
      name: 'productSubtotal',
      title: 'Subtotal Barang Penjual (Snapshot)',
      type: 'number',
      readOnly: true,
    }),
    defineField({
      name: 'courierCommissionAmount',
      title: 'Upah Kurir per Pesanan (Snapshot)',
      type: 'number',
      readOnly: true,
    }),
    defineField({
      name: 'kalurahanFeeAmount',
      title: 'Kas Kalurahan per Pesanan (Snapshot)',
      type: 'number',
      readOnly: true,
    }),
    defineField({
      name: 'completedAt',
      title: 'Waktu Pesanan Selesai',
      type: 'datetime',
      readOnly: true,
    }),
    defineField({
      name: 'exceededFloatCash',
      title: 'Menggunakan Dana Talangan Kurir',
      type: 'boolean',
      initialValue: false,
      readOnly: true,
    }),
    defineField({
      name: 'settlementId',
      title: 'ID Buku Setoran Harian Kurir',
      type: 'string',
      readOnly: true,
    }),
    defineField({
      name: 'processingAt',
      title: 'Waktu Mulai Disiapkan Penjual',
      type: 'datetime',
      readOnly: true,
    }),
    defineField({
      name: 'acceptedAt',
      title: 'Waktu Diterima Kurir',
      type: 'datetime',
      readOnly: true,
    }),
    defineField({
      name: 'deliveringAt',
      title: 'Waktu Mulai Dikirim ke Pembeli',
      type: 'datetime',
      readOnly: true,
    }),
    defineField({
      name: 'deliveredAt',
      title: 'Waktu Diserahkan ke Pembeli',
      type: 'datetime',
      readOnly: true,
    }),
    defineField({
      name: 'estimatedPrepMinutes',
      title: 'Estimasi Penyiapan Penjual (Menit)',
      type: 'number',
      readOnly: true,
    }),
    defineField({
      name: 'estimatedDeliveryMinutes',
      title: 'Estimasi Pengiriman Kurir (Menit)',
      type: 'number',
      readOnly: true,
    }),
    defineField({
      name: 'hasSubmittedReview',
      title: 'Sudah Dinilai Pembeli',
      type: 'boolean',
      initialValue: false,
      readOnly: true,
    }),
    defineField({
      name: 'shippingDistanceKm',
      title: 'Jarak Ongkir (km)',
      type: 'number',
      readOnly: true,
    }),
    defineField({
      name: 'isDistanceBasedShipping',
      title: 'Ongkir Berbasis Jarak',
      type: 'boolean',
      initialValue: false,
      readOnly: true,
    }),
    defineField({
      name: 'destinationCoords',
      title: 'Koordinat Tujuan Pengantaran',
      type: 'geopoint',
      readOnly: true,
    }),
    defineField({
      name: 'dusun',
      title: 'Padukuhan Tujuan',
      type: 'string',
    }),
    defineField({
      name: 'cancellationReason',
      title: 'Alasan Pembatalan',
      type: 'text',
      rows: 2,
    }),
    defineField({
      name: 'refundRequestedAt',
      title: 'Waktu Perlu Refund',
      type: 'datetime',
      readOnly: true,
    }),
    defineField({
      name: 'refundedAt',
      title: 'Waktu Refund Selesai',
      type: 'datetime',
      readOnly: true,
    }),
    defineField({
      name: 'refundNote',
      title: 'Catatan Refund',
      type: 'text',
      rows: 2,
    }),
  ],
  preview: {
    select: {
      orderNumber: 'orderNumber',
      customerName: 'customerName',
      totalAmount: 'totalAmount',
      paymentMethod: 'paymentMethod',
      paymentStatus: 'paymentStatus',
      status: 'status',
    },
    prepare({
      orderNumber,
      customerName,
      totalAmount,
      paymentMethod,
      paymentStatus,
      status,
    }) {
      const payLabel =
        paymentMethod === 'qris'
          ? paymentStatus === 'paid'
            ? 'QRIS LUNAS'
            : paymentStatus === 'refund_pending'
              ? 'QRIS PERLU REFUND'
              : paymentStatus === 'refunded'
                ? 'QRIS REFUNDED'
                : 'QRIS UNPAID'
          : 'COD'
      return {
        title: `${orderNumber || 'ORD'} - ${customerName || 'Warga'}`,
        subtitle: `Rp ${(totalAmount || 0).toLocaleString('id-ID')} • ${payLabel} • ${status || 'pending'}`,
      }
    },
  },
})

