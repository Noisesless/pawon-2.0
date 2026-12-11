import { defineField, defineType } from 'sanity'
import { CogIcon } from '@sanity/icons'
import { validateCRC16 } from '@/lib/qrisEngine'

export const appSettingsType = defineType({
  name: 'appSettings',
  title: 'Pengaturan Aplikasi',
  type: 'document',
  icon: CogIcon,
  fields: [
    defineField({
      name: 'adminPhone',
      title: 'Nomor WhatsApp Admin Pusat',
      type: 'string',
      description: 'Nomor utama yang akan menerima laporan pesanan baru (Format: 08xxx atau 628xxx).',
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: 'defaultShippingFee',
      title: 'Biaya Ongkir Flat',
      type: 'number',
      description: 'Biaya kirim standar yang dibayar pembeli untuk wilayah Kalurahan Pondokrejo.',
      initialValue: 6000,
    }),
    defineField({
      name: 'courierCommissionAmount',
      title: 'Upah Kurir per Pesanan (Rp)',
      type: 'number',
      description: 'Bagian upah/komisi kurir dari ongkir per pesanan selesai.',
      initialValue: 4000,
    }),
    defineField({
      name: 'kalurahanFeeAmount',
      title: 'Kas Kalurahan per Pesanan (Rp)',
      type: 'number',
      description: 'Bagian pendapatan kas Kalurahan/PAWON dari ongkir per pesanan selesai.',
      initialValue: 2000,
    }),
    defineField({
      name: 'defaultCourierFloatCash',
      title: 'Kas Awal Harian Kurir (Rp)',
      type: 'number',
      description: 'Modal kas pegangan harian setiap kurir untuk pembayaran ke penjual UMKM.',
      initialValue: 100000,
    }),
    defineField({
      name: 'dailySettlementCutoffHour',
      title: 'Jam Reset & Setoran Harian Kurir (WIB)',
      type: 'number',
      description: 'Jam batas tutup buku laporan kas harian kurir (contoh: 16 untuk pukul 16:00 WIB).',
      initialValue: 16,
    }),
    defineField({
      name: 'maxSettlementDelayHours',
      title: 'Batas Maksimal Laporan Tertunda (Jam)',
      type: 'number',
      description: 'Batas maksimal keterlambatan setor/refill kurir sebelum dibekukan dari antrean (48 jam = 2x24 jam).',
      initialValue: 48,
    }),
    defineField({
      name: 'financeLedgerStartedAt',
      title: 'Waktu Mulai Buku Kas Kurir',
      type: 'datetime',
      description: 'Order selesai sebelum waktu ini diabaikan dari rekap kas kurir.',
    }),
    defineField({
      name: 'siteName',
      title: 'Nama Aplikasi',
      type: 'string',
      initialValue: 'PAWON PONDOKREJO',
    }),
    defineField({
      name: 'isMaintenance',
      title: 'Mode Perbaikan (Maintenance)',
      type: 'boolean',
      initialValue: false,
      description: 'Aktifkan ini jika ingin menutup akses belanja sementara untuk pemeliharaan sistem.',
    }),
    defineField({
      name: 'isOperatingHoursEnabled',
      title: 'Aktifkan Jadwal Jam Operasional PAWON',
      type: 'boolean',
      initialValue: false,
      description: 'Jika aktif, pembeli hanya bisa checkout dalam rentang jam buka dan jam tutup WIB.',
    }),
    defineField({
      name: 'operatingOpenHour',
      title: 'Jam Buka PAWON (WIB)',
      type: 'number',
      initialValue: 7,
      description: 'Jam buka layanan marketplace setiap hari (0-23 WIB, contoh: 7 untuk 07:00 WIB).',
    }),
    defineField({
      name: 'operatingCloseHour',
      title: 'Jam Tutup PAWON (WIB)',
      type: 'number',
      initialValue: 16,
      description: 'Jam tutup layanan marketplace setiap hari (0-23 WIB, contoh: 16 untuk 16:00 WIB).',
    }),
    defineField({
      name: 'operatingClosedMessage',
      title: 'Pesan Saat PAWON Tutup / Maintenance',
      type: 'string',
      description: 'Pesan khusus yang ditampilkan kepada warga saat layanan sedang tutup atau maintenance.',
    }),
    defineField({
      name: 'isDistanceShippingEnabled',
      title: 'Aktifkan Ongkir Otomatis Berbasis Jarak',
      type: 'boolean',
      initialValue: false,
      description: 'Jika aktif, ongkir dan upah kurir otomatis disesuaikan jarak penjual ke titik tujuan pembeli (selisih jarak masuk ke upah kurir).',
    }),
    defineField({
      name: 'shippingBaseKm',
      title: 'Batas Jarak Dasar Tarif Flat (Km)',
      type: 'number',
      initialValue: 2,
      description: 'Jarak maksimal (km) yang masih menggunakan tarif ongkir dasar.',
    }),
    defineField({
      name: 'shippingExtraFeePerKm',
      title: 'Tambahan Ongkir per Km Berikutnya (Rp)',
      type: 'number',
      initialValue: 2000,
      description: 'Tambahan biaya per kilometer setelah melewati jarak dasar (masuk ke upah kurir).',
    }),
    defineField({
      name: 'shippingMaxFee',
      title: 'Batas Maksimal Ongkir Jarak (Rp)',
      type: 'number',
      initialValue: 15000,
      description: 'Plafon maksimal ongkir per pesanan agar tetap terjangkau bagi warga.',
    }),
    defineField({
      name: 'shippingMode',
      title: 'Mode Perhitungan Ongkir',
      type: 'string',
      options: {
        list: [
          { title: 'Berbasis Padukuhan (Dusun)', value: 'dusun' },
          { title: 'Berbasis Jarak (GPS)', value: 'distance' },
          { title: 'Tarif Flat', value: 'flat' },
        ],
        layout: 'radio',
      },
      initialValue: 'dusun',
    }),
    defineField({
      name: 'shippingCrossDusunFee',
      title: 'Tambahan Ongkir Lintas Padukuhan (Rp)',
      type: 'number',
      initialValue: 2000,
      description: 'Tambahan biaya per toko yang berada di padukuhan berbeda dari pembeli (masuk ke upah kurir).',
    }),
    defineField({
      name: 'adminPin',
      title: 'PIN Akses Dasbor Admin (/admin)',
      type: 'string',
      initialValue: '12341',
      description: 'PIN rahasia untuk login ke Pusat Kendali Admin (/admin).',
    }),
    defineField({
      name: 'isSopAutoEnabled',
      title: 'Aktifkan SOP Pembatalan & Penyelesaian Otomatis',
      type: 'boolean',
      initialValue: true,
      description: 'Menjalankan penutupan otomatis transaksi yang melewati batas SLA di server production.',
    }),
    defineField({
      name: 'sopPendingCancelHours',
      title: 'Batas Batal Otomatis Pending COD/QRIS (Jam)',
      type: 'number',
      initialValue: 24,
      description: 'Pesanan menunggu konfirmasi/pembayaran lebih dari batas jam ini akan dibatalkan otomatis.',
    }),
    defineField({
      name: 'sopStuckWarningHours',
      title: 'Batas Peringatan Pesanan Macet (Jam)',
      type: 'number',
      initialValue: 4,
      description: 'Menampilkan tanda peringatan macet di Dasbor Admin jika pesanan tidak bergerak.',
    }),
    defineField({
      name: 'sopDeliveredCompleteHours',
      title: 'Batas Selesai Otomatis Setelah Diantar (Jam)',
      type: 'number',
      initialValue: 24,
      description: 'Pesanan berstatus delivered otomatis ditandai selesai jika pembeli tidak konfirmasi.',
    }),
    defineField({
      name: 'sopProcessingCancelHours',
      title: 'Batas Batal Otomatis Pesanan Macet (Jam)',
      type: 'number',
      initialValue: 48,
      description: 'Pesanan diproses/dikirim yang macet melebihi batas jam ini ditutup otomatis oleh SOP.',
    }),
    defineField({
      name: 'sopCourierTimeoutMinutes',
      title: 'Batas Waktu Respons Kurir (Menit)',
      type: 'number',
      initialValue: 5,
      description: 'Jika kurir antrean tidak merespons melewati batas menit ini, tugas dialihkan otomatis ke kurir aktif berikutnya.',
    }),
    defineField({
      name: 'sopQrisTimeoutMinutes',
      title: 'Batas Pembayaran QRIS (Menit)',
      type: 'number',
      initialValue: 20,
      description: 'Pesanan QRIS yang belum dibayar / belum diverifikasi lunas melebihi batas menit ini akan dibatalkan otomatis.',
    }),
    defineField({
      name: 'estimatedPrepMinutes',
      title: 'Estimasi Penyiapan Barang Penjual (Menit)',
      type: 'number',
      initialValue: 15,
      description: 'Estimasi durasi penjual menyiapkan pesanan yang ditampilkan kepada pembeli saat status Diproses.',
    }),
    defineField({
      name: 'estimatedDeliveryMinutes',
      title: 'Estimasi Pengiriman Kurir (Menit)',
      type: 'number',
      initialValue: 20,
      description: 'Estimasi durasi pengantaran kurir hingga alamat pembeli saat status Dikirim.',
    }),
    defineField({
      name: 'sopLastRunAt',
      title: 'Waktu Terakhir Worker SOP Berjalan',
      type: 'datetime',
      readOnly: true,
    }),
    defineField({
      name: 'isQrisEnabled',
      title: 'Aktifkan Pembayaran Dynamic QRIS',
      type: 'boolean',
      initialValue: true,
      description: 'Matikan saklar ini jika pembayaran QRIS sedang dalam masa pengurusan atau pemeliharaan.',
    }),
    defineField({
      name: 'qrisMerchantName',
      title: 'Nama Merchant QRIS',
      type: 'string',
      initialValue: 'PAWON PONDOKREJO',
      description: 'Nama merchant resmi yang ditampilkan di kartu pembayaran QRIS (maks. 25 karakter).',
      validation: (rule) => rule.max(25),
    }),
    defineField({
      name: 'qrisNmid',
      title: 'NMID (National Merchant ID) QRIS',
      type: 'string',
      initialValue: 'ID1026654710957',
      description: 'Nomor NMID yang tertera pada lembar cetak QRIS resmi (contoh: ID1026...).',
    }),
    defineField({
      name: 'qrisStaticPayload',
      title: 'Payload String QRIS Statis (EMVCo)',
      type: 'text',
      rows: 4,
      description:
        'Tempel teks string hasil scan QRIS Statis resmi dari Bank/BPD/BRI/E-Wallet (diawali 000201010211...). Sistem akan otomatis mengubahnya menjadi QRIS Dinamis dengan nominal terkunci sesuai total belanja warga.',
      validation: (rule) =>
        rule.custom((val) => {
          if (!val || !val.trim()) return true
          return validateCRC16(val)
            ? true
            : 'Checksum CRC-16 atau format TLV EMVCo QRIS tidak valid. Pastikan string diawali 000201 dan tidak terpotong.'
        }),
    }),
  ],
  preview: {
    prepare() {
      return {
        title: 'Konfigurasi Global PAWON',
      }
    },
  },
})
