import type { Metadata } from 'next'
import Link from 'next/link'
import {
  ArrowLeft,
  Store,
  Upload,
  Smartphone,
  Power,
  LayoutDashboard,
  MapPin,
  MessageCircle,
} from 'lucide-react'

export const metadata: Metadata = {
  title: 'Buku Panduan Penjual',
  description:
    'Panduan mengelola lapak UMKM, katalog produk/jasa, titik lokasi GPS peta UMKM, dan konfirmasi pesanan via WhatsApp di PAWON Pondokrejo.',
  alternates: { canonical: '/manual/penjual' },
}

export default function SellerManualPage() {
  return (
    <div className="container mx-auto px-4 py-12 max-w-4xl">
      <Link href="/" className="inline-flex items-center gap-2 text-green-700 font-bold mb-8 hover:underline">
        <ArrowLeft className="w-4 h-4" /> Kembali ke Beranda
      </Link>

      <div className="bg-white rounded-[3rem] p-8 md:p-12 shadow-xl border border-slate-100">
        <div className="mb-12 border-b border-slate-100 pb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 bg-blue-100 text-blue-600 rounded-3xl mb-6">
            <Store className="w-8 h-8" />
          </div>
          <h1 className="text-3xl md:text-5xl font-black text-slate-900 mb-4 tracking-tighter">
            Panduan Penjual UMKM &amp; Jasa
          </h1>
          <p className="text-lg text-slate-500 font-medium">
            Langkah praktis mengelola lapak digital Anda di Pasar Warga Pondokrejo (PAWON).
          </p>
        </div>

        <div className="space-y-12">
          {/* Section 1 */}
          <section>
            <h2 className="text-2xl font-black text-slate-900 mb-6 flex items-center gap-3">
              <span className="w-8 h-8 rounded-full bg-slate-900 text-white flex items-center justify-center text-sm">
                1
              </span>
              Pendaftaran &amp; Akses Portal Lapak (/lapak)
            </h2>
            <div className="grid gap-4 pl-11">
              <div className="bg-slate-50 p-6 rounded-3xl flex items-start gap-4">
                <Smartphone className="w-6 h-6 text-slate-400 flex-shrink-0 mt-1" />
                <div>
                  <h4 className="font-bold text-slate-900 mb-2">Masuk ke Dasbor Lapak</h4>
                  <p className="text-slate-600 leading-relaxed text-sm">
                    Buka halaman <strong>Portal Lapak</strong> (<code>/lapak</code>). Masuk menggunakan{' '}
                    <strong>Nomor WhatsApp terdaftar</strong> dan <strong>PIN Keamanan</strong>. Jika belum
                    terdaftar, Anda dapat mengajukan pendaftaran mitra UMKM melalui halaman{' '}
                    <Link href="/register-vendor" className="text-green-700 font-bold hover:underline">
                      Daftar Lapak
                    </Link>
                    .
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* Section 2 */}
          <section>
            <h2 className="text-2xl font-black text-slate-900 mb-6 flex items-center gap-3">
              <span className="w-8 h-8 rounded-full bg-slate-900 text-white flex items-center justify-center text-sm">
                2
              </span>
              Mengelola Katalog Produk atau Jasa
            </h2>
            <div className="grid gap-4 pl-11">
              <div className="bg-slate-50 p-6 rounded-3xl flex items-start gap-4">
                <Upload className="w-6 h-6 text-slate-400 flex-shrink-0 mt-1" />
                <div>
                  <h4 className="font-bold text-slate-900 mb-2">Tab Produk / Jasa di Dasbor</h4>
                  <p className="text-slate-600 leading-relaxed text-sm">
                    Masuk ke tab <strong>Produk</strong> (untuk penjual barang) atau <strong>Jasa</strong>{' '}
                    (untuk penyedia layanan). Anda bisa menambah item baru, memperbarui harga, mengatur promo,
                    dan mengunggah foto langsung dari galeri HP. Perubahan langsung tayang di katalog PAWON.
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* Section 3 */}
          <section>
            <h2 className="text-2xl font-black text-slate-900 mb-6 flex items-center gap-3">
              <span className="w-8 h-8 rounded-full bg-slate-900 text-white flex items-center justify-center text-sm">
                3
              </span>
              Menerima &amp; Mengonfirmasi Pesanan
            </h2>
            <div className="grid gap-4 pl-11">
              <div className="bg-slate-50 p-6 rounded-3xl">
                <div className="flex items-center gap-2 mb-2">
                  <MessageCircle className="w-4 h-4 text-green-600" />
                  <h4 className="font-bold text-slate-900">Notifikasi WhatsApp Otomatis &amp; Tab Pesanan</h4>
                </div>
                <p className="text-slate-600 leading-relaxed text-sm mb-3">
                  Setiap ada pesanan baru (COD maupun QRIS yang sudah terverifikasi Admin), sistem mengirim{' '}
                  <strong>pesan WhatsApp otomatis beserta tautan konfirmasi cepat</strong> ke HP Anda, sekaligus
                  menampilkannya di tab <strong>Pesanan</strong> pada Portal Lapak.
                </p>
                <ul className="list-disc ml-5 text-sm text-slate-600 space-y-2">
                  <li>
                    <strong>Konfirmasi Ketersediaan:</strong> Klik tautan konfirmasi di WhatsApp atau di tab
                    Pesanan untuk menyatakan barang siap/ada (atau tolak jika stok habis).
                  </li>
                  <li>
                    <strong>Pembayaran Tunai dari Kurir:</strong> Saat kurir datang mengambil pesanan produk,
                    kurir membayar harga barang <strong>secara tunai langsung kepada Anda</strong> (baik untuk
                    pesanan COD maupun QRIS).
                  </li>
                  <li>
                    <strong>Penjual Jasa:</strong> Cek detail jadwal dari notifikasi WhatsApp, hubungi pembeli
                    untuk konfirmasi harga/kesanggupan, lalu kerjakan sesuai jadwal.
                  </li>
                </ul>
              </div>
            </div>
          </section>

          {/* Section 4 */}
          <section>
            <h2 className="text-2xl font-black text-slate-900 mb-6 flex items-center gap-3">
              <span className="w-8 h-8 rounded-full bg-slate-900 text-white flex items-center justify-center text-sm">
                4
              </span>
              Profil Toko, Jam Buka &amp; Titik Lokasi Peta UMKM
            </h2>
            <div className="grid gap-4 pl-11">
              <div className="bg-blue-50 p-6 rounded-3xl border border-blue-100">
                <div className="flex items-center gap-2 mb-3">
                  <Power className="w-5 h-5 text-blue-600" />
                  <h4 className="font-bold text-blue-900">Status Buka / Tutup Lapak</h4>
                </div>
                <p className="text-blue-800 leading-relaxed text-sm">
                  Buka tab <strong>Profil Toko</strong> di Portal Lapak. Gunakan saklar{' '}
                  <strong>Status Operasional</strong> dan isi <em>Pesan Penutupan</em> saat lapak sedang libur
                  agar pembeli tidak melakukan checkout saat Anda tutup.
                </p>
              </div>
              <div className="bg-green-50 p-6 rounded-3xl border border-green-100">
                <div className="flex items-center gap-2 mb-3">
                  <MapPin className="w-5 h-5 text-green-600" />
                  <h4 className="font-bold text-green-900">Simpan Koordinat GPS Lapak</h4>
                </div>
                <p className="text-green-800 leading-relaxed text-sm">
                  Di tab <strong>Profil Toko</strong>, tekan tombol pengambilan lokasi GPS saat Anda berada di
                  lapak/warung lalu simpan. Titik lokasi ini membantu kurir menemukan lapak Anda dan
                  menampilkan usaha Anda pada <strong>Peta Sebaran UMKM Pondokrejo</strong>.
                </p>
              </div>
            </div>
          </section>
        </div>

        <div className="mt-16 pt-8 border-t border-slate-100 flex flex-col md:flex-row items-center justify-between gap-6">
          <p className="text-sm font-bold text-slate-500">
            Perlu bantuan perubahan data usaha atau PIN? Hubungi Admin Kalurahan.
          </p>
          <Link
            href="/lapak"
            className="px-8 py-4 bg-slate-900 text-white font-black rounded-2xl hover:bg-slate-800 transition-colors shadow-lg active:scale-95 text-center w-full md:w-auto flex items-center justify-center gap-2"
          >
            <LayoutDashboard className="w-5 h-5" /> Buka Portal Lapak
          </Link>
        </div>
      </div>
    </div>
  )
}
