import type { Metadata } from 'next'
import Link from 'next/link'
import {
  ArrowLeft,
  ShoppingBag,
  Truck,
  CheckCircle2,
  UserCheck,
  Briefcase,
  QrCode,
} from 'lucide-react'

export const metadata: Metadata = {
  title: 'Buku Panduan Pembeli',
  description:
    'Panduan lengkap berbelanja produk UMKM, membayar dengan COD atau QRIS Dinamis, memesan jasa, dan melacak pesanan di PAWON Pondokrejo.',
  alternates: { canonical: '/manual/pembeli' },
}

export default function BuyerManualPage() {
  return (
    <div className="container mx-auto px-4 py-12 max-w-4xl">
      <Link href="/" className="inline-flex items-center gap-2 text-green-700 font-bold mb-8 hover:underline">
        <ArrowLeft className="w-4 h-4" /> Kembali ke Beranda
      </Link>

      <div className="bg-white rounded-[2rem] sm:rounded-[3rem] p-5 sm:p-8 md:p-12 shadow-xl border border-slate-100">
        <div className="mb-8 sm:mb-12 border-b border-slate-100 pb-6 sm:pb-8">
          <div className="inline-flex items-center justify-center w-14 h-14 sm:w-16 sm:h-16 bg-green-100 text-green-600 rounded-2xl sm:rounded-3xl mb-4 sm:mb-6">
            <ShoppingBag className="w-7 h-7 sm:w-8 sm:h-8" />
          </div>
          <h1 className="text-2xl sm:text-3xl md:text-5xl font-black text-slate-900 mb-3 sm:mb-4 tracking-tighter">
            Panduan Pembeli
          </h1>
          <p className="text-base sm:text-lg text-slate-500 font-medium">
            Langkah mudah berbelanja produk UMKM, membayar COD atau QRIS, dan memesan jasa di Pasar Warga
            Pondokrejo (PAWON).
          </p>
        </div>

        <div className="space-y-8 sm:space-y-12">
          {/* Section 1 */}
          <section>
            <h2 className="text-lg sm:text-2xl font-black text-slate-900 mb-4 sm:mb-6 flex items-center gap-3">
              <span className="w-8 h-8 rounded-full bg-slate-900 text-white flex items-center justify-center text-sm shrink-0">
                1
              </span>
              Belanja Produk UMKM &amp; Checkout
            </h2>
            <div className="grid gap-4 pl-0 sm:pl-11">
              <div className="bg-slate-50 p-4 sm:p-6 rounded-2xl sm:rounded-3xl">
                <h4 className="font-bold text-slate-900 mb-2">A. Memilih Produk</h4>
                <p className="text-slate-600 leading-relaxed text-sm">
                  Masuk ke menu <strong>Produk</strong> atau pilih kategori yang Anda cari. Klik tombol{' '}
                  <strong>&quot;Tambah ke Keranjang&quot;</strong>. Anda dapat menggabungkan produk dari
                  beberapa lapak UMKM sekaligus dalam satu pesanan.
                </p>
              </div>
              <div className="bg-slate-50 p-4 sm:p-6 rounded-2xl sm:rounded-3xl">
                <h4 className="font-bold text-slate-900 mb-2">B. Mengisi Data &amp; Patokan Rumah</h4>
                <p className="text-slate-600 leading-relaxed text-sm">
                  Buka ikon keranjang di pojok kanan atas lalu tekan <strong>Checkout</strong>. Isi Nama
                  Lengkap, Nomor WhatsApp aktif, serta{' '}
                  <strong>Alamat Lengkap dan Ciri-Ciri / Patokan Rumah</strong> (misal: warna pagar, dekat
                  masjid/gang) agar kurir cepat menemukan rumah Anda. Ongkos kirim mulai{' '}
                  <strong>Rp4.000</strong> per padukuhan, dan harga produk di etalase sudah termasuk
                  kontribusi layanan Kalurahan.
                </p>
              </div>
              <div className="bg-slate-50 p-4 sm:p-6 rounded-2xl sm:rounded-3xl">
                <div className="flex items-center gap-2 mb-2">
                  <QrCode className="w-4 h-4 text-green-600 shrink-0" />
                  <h4 className="font-bold text-slate-900">C. Pilih Metode Pembayaran (COD atau QRIS)</h4>
                </div>
                <ul className="list-disc ml-5 text-slate-600 leading-relaxed text-sm space-y-1.5">
                  <li>
                    <strong>Bayar di Tempat (COD):</strong> Pesanan langsung diteruskan ke penjual dan kurir
                    desa. Anda membayar tunai kepada kurir saat barang tiba.
                  </li>
                  <li>
                    <strong>QRIS (m-Banking / E-Wallet):</strong> Setelah Anda menekan{' '}
                    <strong>Buat Pesanan</strong>, sistem menampilkan <strong>QRIS Dinamis</strong> sesuai
                    total belanja dan ongkir. Tombol lanjut &amp; pelacakan tetap terkunci sampai Admin
                    mengonfirmasi pembayaran lunas, barulah pesanan diproses ke penjual dan kurir.
                  </li>
                </ul>
              </div>
            </div>
          </section>

          {/* Section 2 */}
          <section>
            <h2 className="text-lg sm:text-2xl font-black text-slate-900 mb-4 sm:mb-6 flex items-center gap-3">
              <span className="w-8 h-8 rounded-full bg-slate-900 text-white flex items-center justify-center text-sm shrink-0">
                2
              </span>
              Memesan Layanan Jasa (Servis, Instalasi)
            </h2>
            <div className="grid gap-4 pl-0 sm:pl-11">
              <div className="bg-purple-50 p-4 sm:p-6 rounded-2xl sm:rounded-3xl border border-purple-100">
                <div className="flex items-center gap-2 mb-3">
                  <Briefcase className="w-5 h-5 text-purple-600 shrink-0" />
                  <h4 className="font-bold text-purple-900">Pesanan Jasa Bersifat Langsung</h4>
                </div>
                <p className="text-purple-800 leading-relaxed text-sm">
                  Layanan jasa <strong>tidak masuk ke keranjang belanja</strong>. Buka halaman{' '}
                  <strong>Jasa</strong>, pilih layanan yang dibutuhkan, lalu isi formulir pemesanan langsung
                  (tanggal, jam, dan alamat/patokan). Penyedia jasa akan menerima notifikasi WhatsApp dan
                  menghubungi Anda untuk konfirmasi jadwal serta kesepakatan pengerjaan.
                </p>
              </div>
            </div>
          </section>

          {/* Section 3 */}
          <section>
            <h2 className="text-lg sm:text-2xl font-black text-slate-900 mb-4 sm:mb-6 flex items-center gap-3">
              <span className="w-8 h-8 rounded-full bg-slate-900 text-white flex items-center justify-center text-sm shrink-0">
                3
              </span>
              Melacak Pesanan &amp; Aplikasi HP (PWA)
            </h2>
            <div className="grid gap-4 pl-0 sm:pl-11">
              <div className="bg-slate-50 p-4 sm:p-6 rounded-2xl sm:rounded-3xl flex items-start gap-3 sm:gap-4">
                <Truck className="w-6 h-6 text-slate-400 mt-1 shrink-0" />
                <div>
                  <h4 className="font-bold text-slate-900 mb-2">Lacak Pesanan Real-Time (/track)</h4>
                  <p className="text-slate-600 leading-relaxed text-sm">
                    Setelah pesanan diproses, Anda menerima <strong>ID Pesanan</strong> (<code>ORD-...</code>)
                    dan tautan lacak lewat WhatsApp. Halaman Lacak menampilkan{' '}
                    <strong>Nama, Foto, Jenis Kendaraan, Plat Nomor, dan Kontak Kurir</strong> setelah kurir
                    resmi menerima tugas.
                  </p>
                  <p className="text-slate-600 leading-relaxed text-sm mt-3">
                    Bila salah satu toko kehabisan stok, hanya barang dari toko itu yang dibatalkan: pesanan
                    Anda <strong>tidak dibatalkan seluruhnya</strong> dan barang dari toko lain tetap diantar.
                    Ongkir dihitung ulang dari toko yang tersisa, selisihnya dikembalikan ke Anda, dan ID
                    pesanan tetap sama. Kabar pembatalan sampai lewat WhatsApp; nominal refund selalu dicantumkan
                    agar tidak rancu dengan sisa tagihan.
                  </p>
                </div>
              </div>
              <div className="bg-slate-50 p-4 sm:p-6 rounded-2xl sm:rounded-3xl flex items-start gap-3 sm:gap-4">
                <UserCheck className="w-6 h-6 text-slate-400 mt-1 shrink-0" />
                <div>
                  <h4 className="font-bold text-slate-900 mb-2">Riwayat Pembeli &amp; Pasang di HP</h4>
                  <p className="text-slate-600 leading-relaxed text-sm">
                    Masuk di halaman <strong>Lacak Pesanan</strong> menggunakan Nomor WhatsApp dan PIN untuk
                    melihat seluruh riwayat transaksi. Untuk akses lebih cepat dari layar utama HP, tekan{' '}
                    <strong>Pasang Aplikasi</strong> pada notifikasi pemasangan PWA di Chrome/Android.
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* Section 4 */}
          <section>
            <h2 className="text-lg sm:text-2xl font-black text-slate-900 mb-4 sm:mb-6 flex items-center gap-3">
              <span className="w-8 h-8 rounded-full bg-slate-900 text-white flex items-center justify-center text-sm shrink-0">
                4
              </span>
              Menyelesaikan Pesanan
            </h2>
            <div className="bg-green-50 p-4 sm:p-6 rounded-2xl sm:rounded-3xl ml-0 sm:ml-11 border border-green-100">
              <div className="flex items-center gap-2 mb-3">
                <CheckCircle2 className="w-5 h-5 text-green-600 shrink-0" />
                <h4 className="font-bold text-green-900">Konfirmasi Pesanan Diterima</h4>
              </div>
              <p className="text-green-800 leading-relaxed text-sm">
                Setelah barang diterima dari kurir atau jasa selesai dikerjakan, tekan tombol konfirmasi pada
                tautan WhatsApp atau halaman Lacak Pesanan agar transaksi tercatat tuntas 100% di sistem
                Kalurahan.
              </p>
            </div>
          </section>
        </div>

        <div className="mt-16 pt-8 border-t border-slate-100 flex flex-col md:flex-row items-center justify-between gap-6">
          <p className="text-sm font-bold text-slate-500">
            Butuh bantuan pesanan? Hubungi Admin PAWON Kalurahan Pondokrejo.
          </p>
          <Link
            href="/track"
            className="px-8 py-4 bg-slate-900 text-white font-black rounded-2xl hover:bg-slate-800 transition-colors shadow-lg active:scale-95 text-center w-full md:w-auto"
          >
            Mulai Lacak Pesanan
          </Link>
        </div>
      </div>
    </div>
  )
}
