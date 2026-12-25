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
  BellRing,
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

      <div className="bg-white rounded-[2rem] sm:rounded-[3rem] p-5 sm:p-8 md:p-12 shadow-xl border border-slate-100">
        <div className="mb-8 sm:mb-12 border-b border-slate-100 pb-6 sm:pb-8">
          <div className="inline-flex items-center justify-center w-14 h-14 sm:w-16 sm:h-16 bg-blue-100 text-blue-600 rounded-2xl sm:rounded-3xl mb-4 sm:mb-6">
            <Store className="w-7 h-7 sm:w-8 sm:h-8" />
          </div>
          <h1 className="text-2xl sm:text-3xl md:text-5xl font-black text-slate-900 mb-3 sm:mb-4 tracking-tighter">
            Panduan Penjual UMKM &amp; Jasa
          </h1>
          <p className="text-base sm:text-lg text-slate-500 font-medium">
            Langkah praktis mengelola lapak digital Anda di Pasar Warga Pondokrejo (PAWON).
          </p>
        </div>

        <div className="space-y-8 sm:space-y-12">
          {/* Section 1 */}
          <section>
            <h2 className="text-lg sm:text-2xl font-black text-slate-900 mb-4 sm:mb-6 flex items-center gap-3">
              <span className="w-8 h-8 rounded-full bg-slate-900 text-white flex items-center justify-center text-sm shrink-0">
                1
              </span>
              Pendaftaran &amp; Akses Portal Lapak (/lapak)
            </h2>
            <div className="grid gap-4 pl-0 sm:pl-11">
              <div className="bg-slate-50 p-4 sm:p-6 rounded-2xl sm:rounded-3xl flex items-start gap-3 sm:gap-4">
                <Smartphone className="w-6 h-6 text-slate-400 shrink-0 mt-1" />
                <div>
                  <h4 className="font-bold text-slate-900 mb-2">Masuk &amp; Sesi Tersimpan 14 Hari</h4>
                  <p className="text-slate-600 leading-relaxed text-sm">
                    Buka <strong>Portal Lapak</strong> (<code>/lapak</code>) dari menu atas atau halaman mobile
                    lalu masuk memakai <strong>Nomor WhatsApp terdaftar</strong> dan <strong>PIN Keamanan</strong>.
                    Sesi login tersimpan otomatis <strong>selama 14 hari</strong> di HP atau aplikasi PWA Anda
                    sehingga tidak perlu login ulang berulang kali. Belum terdaftar? Ajukan lewat{' '}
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
            <h2 className="text-lg sm:text-2xl font-black text-slate-900 mb-4 sm:mb-6 flex items-center gap-3">
              <span className="w-8 h-8 rounded-full bg-slate-900 text-white flex items-center justify-center text-sm shrink-0">
                2
              </span>
              Mengelola Katalog Produk atau Jasa
            </h2>
            <div className="grid gap-4 pl-0 sm:pl-11">
              <div className="bg-slate-50 p-4 sm:p-6 rounded-2xl sm:rounded-3xl flex items-start gap-3 sm:gap-4">
                <Upload className="w-6 h-6 text-slate-400 shrink-0 mt-1" />
                <div>
                  <h4 className="font-bold text-slate-900 mb-2">Tab Produk / Jasa di Dasbor</h4>
                  <p className="text-slate-600 leading-relaxed text-sm">
                    Masuk ke tab <strong>Produk</strong> atau <strong>Jasa</strong> untuk menambah item baru,
                    mengubah harga/stok, mengatur promo, maupun menghapus item yang sudah tidak dijual tanpa
                    merusak riwayat order lama. Saat mengunggah foto produk, gunakan alat potong{' '}
                    <strong>rasio 1:1</strong> agar tampilan katalog seragam. Produk dengan stok{' '}
                    <strong>0</strong> otomatis disembunyikan dari etalase sampai stok diisi kembali. Perubahan
                    langsung tayang di katalog PAWON.
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* Section 3 */}
          <section>
            <h2 className="text-lg sm:text-2xl font-black text-slate-900 mb-4 sm:mb-6 flex items-center gap-3">
              <span className="w-8 h-8 rounded-full bg-slate-900 text-white flex items-center justify-center text-sm shrink-0">
                3
              </span>
              Menerima &amp; Mengonfirmasi Pesanan
            </h2>
            <div className="grid gap-4 pl-0 sm:pl-11">
              <div className="bg-slate-50 p-4 sm:p-6 rounded-2xl sm:rounded-3xl">
                <div className="flex items-center gap-2 mb-2">
                  <MessageCircle className="w-4 h-4 text-green-600 shrink-0" />
                  <h4 className="font-bold text-slate-900">Notifikasi WhatsApp &amp; Verifikasi QRIS</h4>
                </div>
                <p className="text-slate-600 leading-relaxed text-sm mb-3">
                  Untuk pesanan <strong>COD</strong>, notifikasi langsung masuk. Untuk pesanan{' '}
                  <strong>QRIS</strong>, order baru diteruskan ke penjual dan kurir{' '}
                  <strong>setelah Admin mengonfirmasi pembayaran lunas</strong>, sehingga pesanan aman diproses.
                </p>
                <ul className="list-disc ml-5 text-sm text-slate-600 space-y-2">
                  <li>
                    <strong>Pesan Sesuai Toko Sendiri:</strong> Pada pesanan gabungan dari beberapa toko, tiap
                    toko menerima pesan WhatsApp sendiri yang <strong>hanya berisi barang milik tokonya</strong>.
                    Jika 1 pemilik punya 2 toko dengan nomor WA yang sama, tetap masuk 2 pesan berbeda.
                  </li>
                  <li>
                    <strong>Konfirmasi Ketersediaan:</strong> Tekan tombol <strong>Siap Diambil Kurir</strong>{' '}
                    di tab <strong>Pesanan</strong> (atau tautan WhatsApp) bila barang lapak Anda sudah siap.
                    Pada pesanan dari beberapa toko, tombol ini hanya menandai barang toko Anda; sistem
                    menunggu toko lain selesai dulu sebelum memberi kabar siap antar ke kurir dan pembeli.
                  </li>
                  <li>
                    <strong>Info Kurir Penjemput:</strong> Setelah kurir resmi menerima tugas, nama, foto,
                    kendaraan, dan nomor WA kurir tampil langsung di tab Pesanan Anda. Kurir datang menjemput
                    dengan alamat &amp; GPS lapak Anda, lalu membayar tunai harga barang kepada Anda.
                  </li>
                  <li>
                    <strong>Penjual Jasa:</strong> Cek jadwal pada WhatsApp/Dasbor, hubungi pembeli untuk
                    konfirmasi harga &amp; pengerjaan, lalu selesaikan sesuai kesepakatan.
                  </li>
                  <li>
                    <strong>Batalkan Barang Sendiri Saja:</strong> Baik dari tautan WhatsApp maupun tombol{' '}
                    <strong>Batalkan Item Saya</strong> di portal <code>/lapak</code>, pembatalan hanya mencoret
                    barang milik toko Anda: <strong>toko lain tetap diproses</strong>. Isi alasan pembatalan
                    singkat; ongkir dihitung ulang otomatis dan selisihnya dikembalikan ke pembeli. Bila semua
                    toko batal dan pembayaran memakai COD atau QRIS belum lunas, tidak ada pesan pengembalian
                    dana. Tombol ini terbuka sampai kurir mengambil barang; setelah itu harus lewat Admin. Item
                    yang sudah batal tidak ikut dihitung dalam <strong>Riwayat Hari Ini</strong> toko Anda.
                  </li>
                  <li>
                    <strong>Toko yang Lama Tidak Merespons:</strong> Jika pada pesanan gabungan ada toko lain
                    yang sudah siap lalu toko Anda diam melewati batas waktu otomatis (48 jam), hanya barang
                    toko yang diam yang dibatalkan.
                  </li>
                </ul>
              </div>
              <div className="bg-blue-50 p-4 sm:p-5 rounded-2xl sm:rounded-3xl border border-blue-100 flex items-start gap-3">
                <BellRing className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
                <p className="text-blue-900 text-sm leading-relaxed">
                  <strong>Suara Notif &amp; Notif HP:</strong> Nyalakan tombol <strong>Suara Notif</strong> di
                  atas Portal Lapak agar berbunyi saat pesanan baru masuk selama halaman terbuka, dan{' '}
                  <strong>Notif HP</strong> agar tetap masuk saat layar mati. Daftar pesanan juga memperbarui
                  diri otomatis setiap <strong>20 detik</strong>. Khusus pengguna{' '}
                  <strong>iPhone/iPad</strong>, buka PAWON di Safari lalu pilih{' '}
                  <strong>Bagikan &rarr; Tambah ke Layar Utama</strong> dulu supaya tombol Notif HP muncul.
                </p>
              </div>
            </div>
          </section>

          {/* Section 4 */}
          <section>
            <h2 className="text-lg sm:text-2xl font-black text-slate-900 mb-4 sm:mb-6 flex items-center gap-3">
              <span className="w-8 h-8 rounded-full bg-slate-900 text-white flex items-center justify-center text-sm shrink-0">
                4
              </span>
              Profil Toko, Alamat Jemput &amp; Titik GPS UMKM
            </h2>
            <div className="grid gap-4 pl-0 sm:pl-11">
              <div className="bg-blue-50 p-4 sm:p-6 rounded-2xl sm:rounded-3xl border border-blue-100">
                <div className="flex items-center gap-2 mb-3">
                  <Power className="w-5 h-5 text-blue-600 shrink-0" />
                  <h4 className="font-bold text-blue-900">Status Buka / Tutup Lapak</h4>
                </div>
                <p className="text-blue-800 leading-relaxed text-sm">
                  Buka tab <strong>Profil Toko</strong> di Portal Lapak. Gunakan saklar{' '}
                  <strong>Status Operasional</strong> dan isi <em>Pesan Penutupan</em> saat lapak libur agar
                  pembeli tidak melakukan checkout saat Anda tutup.
                </p>
              </div>
              <div className="bg-green-50 p-4 sm:p-6 rounded-2xl sm:rounded-3xl border border-green-100">
                <div className="flex items-center gap-2 mb-3">
                  <MapPin className="w-5 h-5 text-green-600 shrink-0" />
                  <h4 className="font-bold text-green-900">Alamat Lengkap &amp; Koordinat GPS Lapak</h4>
                </div>
                <p className="text-green-800 leading-relaxed text-sm">
                  Lengkapi alamat dan ambil titik GPS saat Anda berada di lapak/warung lalu simpan. Alamat dan
                  tautan Google Maps lapak Anda otomatis terkirim ke kurir saat penjemputan pesanan serta tampil
                  di <strong>Peta Sebaran UMKM Pondokrejo</strong>.
                </p>
              </div>
            </div>
          </section>
        </div>

        <div className="mt-16 pt-8 border-t border-slate-100 flex flex-col md:flex-row items-center justify-between gap-6">
          <p className="text-sm font-bold text-slate-500">
            Perlu bantuan perubahan data usaha atau PIN? Klik <strong>Hubungi Admin (WA)</strong> di bagian
            bawah halaman utama.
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
