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

      <div className="bg-white rounded-[3rem] p-8 md:p-12 shadow-xl border border-slate-100">
        <div className="mb-12 border-b border-slate-100 pb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 bg-green-100 text-green-600 rounded-3xl mb-6">
            <ShoppingBag className="w-8 h-8" />
          </div>
          <h1 className="text-3xl md:text-5xl font-black text-slate-900 mb-4 tracking-tighter">
            Panduan Pembeli
          </h1>
          <p className="text-lg text-slate-500 font-medium">
            Langkah mudah berbelanja produk UMKM dan memesan jasa di Pasar Warga Pondokrejo (PAWON).
          </p>
        </div>

        <div className="space-y-12">
          {/* Section 1 */}
          <section>
            <h2 className="text-2xl font-black text-slate-900 mb-6 flex items-center gap-3">
              <span className="w-8 h-8 rounded-full bg-slate-900 text-white flex items-center justify-center text-sm">
                1
              </span>
              Belanja Produk UMKM &amp; Checkout
            </h2>
            <div className="grid gap-4 pl-11">
              <div className="bg-slate-50 p-6 rounded-3xl">
                <h4 className="font-bold text-slate-900 mb-2">A. Memilih Produk</h4>
                <p className="text-slate-600 leading-relaxed text-sm">
                  Masuk ke menu <strong>Produk</strong> atau pilih kategori yang Anda cari. Klik tombol{' '}
                  <strong>&quot;Tambah ke Keranjang&quot;</strong>. Anda dapat menggabungkan produk dari
                  beberapa lapak UMKM sekaligus dalam satu pesanan.
                </p>
              </div>
              <div className="bg-slate-50 p-6 rounded-3xl">
                <h4 className="font-bold text-slate-900 mb-2">B. Mengisi Data Pembeli</h4>
                <p className="text-slate-600 leading-relaxed text-sm">
                  Buka ikon keranjang di pojok kanan atas lalu tekan <strong>Checkout</strong>. Pada bagian{' '}
                  <strong>Data Pembeli</strong>, isi Nama Lengkap, Nomor WhatsApp aktif, dan Alamat Lengkap di
                  wilayah Pondokrejo. Ongkos kirim flat desa adalah <strong>Rp6.000</strong> per pesanan.
                </p>
              </div>
              <div className="bg-slate-50 p-6 rounded-3xl">
                <div className="flex items-center gap-2 mb-2">
                  <QrCode className="w-4 h-4 text-green-600" />
                  <h4 className="font-bold text-slate-900">C. Pilih Metode Pembayaran (COD atau QRIS)</h4>
                </div>
                <ul className="list-disc ml-5 text-slate-600 leading-relaxed text-sm space-y-1.5">
                  <li>
                    <strong>Bayar di Tempat (COD):</strong> Pesanan langsung diteruskan ke penjual dan kurir
                    desa. Anda membayar tunai kepada kurir saat barang tiba.
                  </li>
                  <li>
                    <strong>QRIS (m-Banking / E-Wallet):</strong> Sistem menampilkan{' '}
                    <strong>QRIS Dinamis</strong> dengan nominal otomatis sesuai total belanja dan ongkir.
                    Lakukan scan &amp; bayar, lalu tunggu verifikasi cepat dari Admin sebelum kurir menjemput
                    pesanan.
                  </li>
                </ul>
              </div>
            </div>
          </section>

          {/* Section 2 */}
          <section>
            <h2 className="text-2xl font-black text-slate-900 mb-6 flex items-center gap-3">
              <span className="w-8 h-8 rounded-full bg-slate-900 text-white flex items-center justify-center text-sm">
                2
              </span>
              Memesan Layanan Jasa (Servis, Instalasi)
            </h2>
            <div className="grid gap-4 pl-11">
              <div className="bg-purple-50 p-6 rounded-3xl border border-purple-100">
                <div className="flex items-center gap-2 mb-3">
                  <Briefcase className="w-5 h-5 text-purple-600" />
                  <h4 className="font-bold text-purple-900">Pesanan Jasa Bersifat Langsung</h4>
                </div>
                <p className="text-purple-800 leading-relaxed text-sm">
                  Layanan jasa <strong>tidak masuk ke keranjang belanja</strong>. Buka halaman{' '}
                  <strong>Jasa</strong>, pilih layanan yang dibutuhkan, lalu isi formulir pemesanan langsung
                  (tanggal, jam, dan alamat). Penyedia jasa akan menerima notifikasi WhatsApp dan menghubungi
                  Anda untuk konfirmasi jadwal serta kesepakatan pengerjaan.
                </p>
              </div>
            </div>
          </section>

          {/* Section 3 */}
          <section>
            <h2 className="text-2xl font-black text-slate-900 mb-6 flex items-center gap-3">
              <span className="w-8 h-8 rounded-full bg-slate-900 text-white flex items-center justify-center text-sm">
                3
              </span>
              Melacak Pesanan &amp; Riwayat Transaksi
            </h2>
            <div className="grid gap-4 pl-11">
              <div className="bg-slate-50 p-6 rounded-3xl flex items-start gap-4">
                <Truck className="w-6 h-6 text-slate-400 mt-1 flex-shrink-0" />
                <div>
                  <h4 className="font-bold text-slate-900 mb-2">Lacak Pesanan Real-Time (/track)</h4>
                  <p className="text-slate-600 leading-relaxed text-sm">
                    Setelah checkout, Anda menerima <strong>ID Pesanan</strong> (contoh: <code>ORD-...</code>)
                    dan tautan lacak melalui WhatsApp. Nama dan kontak kurir pada halaman Lacak{' '}
                    <strong>baru ditampilkan setelah kurir resmi menerima tugas</strong>, sehingga Anda selalu
                    mendapat informasi kurir yang pasti mengantar.
                  </p>
                </div>
              </div>
              <div className="bg-slate-50 p-6 rounded-3xl flex items-start gap-4">
                <UserCheck className="w-6 h-6 text-slate-400 mt-1 flex-shrink-0" />
                <div>
                  <h4 className="font-bold text-slate-900 mb-2">Riwayat Pembeli (WhatsApp + PIN)</h4>
                  <p className="text-slate-600 leading-relaxed text-sm">
                    Anda juga dapat masuk di halaman <strong>Lacak Pesanan</strong> menggunakan Nomor WhatsApp
                    dan PIN keamanan untuk melihat seluruh riwayat pesanan barang maupun jasa.
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* Section 4 */}
          <section>
            <h2 className="text-2xl font-black text-slate-900 mb-6 flex items-center gap-3">
              <span className="w-8 h-8 rounded-full bg-slate-900 text-white flex items-center justify-center text-sm">
                4
              </span>
              Menyelesaikan Pesanan
            </h2>
            <div className="bg-green-50 p-6 rounded-3xl pl-11 ml-11 border border-green-100">
              <div className="flex items-center gap-2 mb-3">
                <CheckCircle2 className="w-5 h-5 text-green-600" />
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
