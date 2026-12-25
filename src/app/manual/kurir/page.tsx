import type { Metadata } from 'next'
import Link from 'next/link'
import {
  ArrowLeft,
  Bike,
  CheckSquare,
  LogIn,
  Map,
  Package,
  MapPin,
  Wallet,
  BellRing,
} from 'lucide-react'

export const metadata: Metadata = {
  title: 'Buku Panduan Kurir',
  description:
    'Panduan operasional kurir PAWON Pondokrejo: antrean order otomatis, alur Ambil & Mulai Antar, kas awal Rp100.000, upah, dan tutup buku 16:00 WIB.',
  alternates: { canonical: '/manual/kurir' },
}

export default function CourierManualPage() {
  return (
    <div className="container mx-auto px-4 py-12 max-w-4xl">
      <Link href="/" className="inline-flex items-center gap-2 text-green-700 font-bold mb-8 hover:underline">
        <ArrowLeft className="w-4 h-4" /> Kembali ke Beranda
      </Link>

      <div className="bg-white rounded-[2rem] sm:rounded-[3rem] p-5 sm:p-8 md:p-12 shadow-xl border border-slate-100">
        <div className="mb-8 sm:mb-12 border-b border-slate-100 pb-6 sm:pb-8">
          <div className="inline-flex items-center justify-center w-14 h-14 sm:w-16 sm:h-16 bg-orange-100 text-orange-600 rounded-2xl sm:rounded-3xl mb-4 sm:mb-6">
            <Bike className="w-7 h-7 sm:w-8 sm:h-8" />
          </div>
          <h1 className="text-2xl sm:text-3xl md:text-5xl font-black text-slate-900 mb-3 sm:mb-4 tracking-tighter">
            Panduan Kurir Desa
          </h1>
          <p className="text-base sm:text-lg text-slate-500 font-medium">
            Cara menerima tugas, menjemput barang dari 1 atau banyak toko, kas awal, dan tutup buku harian di
            PAWON Pondokrejo.
          </p>
        </div>

        <div className="space-y-8 sm:space-y-12">
          {/* Section 1 */}
          <section>
            <h2 className="text-lg sm:text-2xl font-black text-slate-900 mb-4 sm:mb-6 flex items-center gap-3">
              <span className="w-8 h-8 rounded-full bg-slate-900 text-white flex items-center justify-center text-sm shrink-0">
                1
              </span>
              Akses Portal Kurir &amp; Sesi 14 Hari (/kurir)
            </h2>
            <div className="grid gap-4 pl-0 sm:pl-11">
              <div className="bg-slate-50 p-4 sm:p-6 rounded-2xl sm:rounded-3xl flex items-start gap-3 sm:gap-4">
                <LogIn className="w-6 h-6 text-slate-400 shrink-0 mt-1" />
                <div>
                  <h4 className="font-bold text-slate-900 mb-2">Masuk Cepat &amp; Aktifkan Status Siaga</h4>
                  <p className="text-slate-600 leading-relaxed text-sm">
                    Buka halaman <strong>Kurir</strong> (<code>/kurir</code>) dari menu atas atau halaman mobile,
                    lalu masukkan Nomor WhatsApp terdaftar dan PIN. Sesi login tersimpan otomatis{' '}
                    <strong>selama 14 hari</strong> di HP atau aplikasi PWA Anda. Aktifkan saklar{' '}
                    <strong>Status Saya</strong> lalu tekan <strong>Simpan Status</strong> untuk masuk giliran
                    antrean order otomatis. Matikan saklar saat sedang istirahat.
                    Pastikan data <strong>padukuhan dan titik lokasi</strong> Anda sudah dilengkapi oleh Admin
                    agar prioritas antrean zona dekat (1,5 km) berjalan maksimal.
                    Daftar tugas di portal juga memperbarui sendiri setiap <strong>20 detik</strong>.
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
              Alur Penjemputan &amp; Pengantaran (1-Link)
            </h2>
            <div className="grid gap-4 pl-0 sm:pl-11">
              <div className="bg-slate-50 p-4 sm:p-6 rounded-2xl sm:rounded-3xl flex items-start gap-3 sm:gap-4">
                <Package className="w-6 h-6 text-slate-400 shrink-0 mt-1" />
                <div className="space-y-3">
                  <div>
                    <h4 className="font-bold text-slate-900 mb-1">A. Terima / Tolak Tugas Baru</h4>
                    <p className="text-slate-600 leading-relaxed text-sm">
                      Pesanan QRIS hanya masuk ke kurir setelah pembayaran lunas diverifikasi Admin. Notifikasi
                      WhatsApp dan tab <strong>Tugas Aktif</strong> menampilkan{' '}
                      <strong>
                        Alamat Penjemputan Penjual, Nomor WhatsApp Penjual, tautan Google Maps Lapak, serta
                        Alamat &amp; Patokan Rumah Pembeli
                      </strong>
                      . Jika pesan mencantumkan <strong>Belum pakai GPS</strong>, periksa alamat teks pembeli dan
                      konfirmasi ke Admin bila lokasi berada di luar Pondokrejo. Tekan{' '}
                      <strong>&quot;Terima Order&quot;</strong> (atau tolak jika berhalangan). Konfirmasi di
                      portal tampil langsung di dalam aplikasi agar lancar di HP maupun PWA. Selama Anda belum
                      menekan Terima, nomor WA Anda belum tampil di halaman pembeli supaya pembeli tidak salah
                      menghubungi. Setelah diterima, nama, foto, jenis kendaraan, dan plat nomor Anda tampil di
                      halaman Lacak Pembeli &amp; Penjual.
                    </p>
                  </div>
                  <div>
                    <h4 className="font-bold text-slate-900 mb-1">
                      B. Bayar ke Penjual &amp; Tekan &quot;Ambil &amp; Mulai Antar ke Pembeli&quot;
                    </h4>
                    <p className="text-slate-600 leading-relaxed text-sm">
                      Navigasi ke alamat/titik Maps lapak penjual, bayar harga barang secara tunai menggunakan{' '}
                      <strong>Kas Awal / Talangan</strong>, lalu tekan tombol{' '}
                      <strong>&quot;Ambil &amp; Mulai Antar ke Pembeli&quot;</strong> (1 langkah). Pembeli
                    otomatis mendapat kabar bahwa kurir sedang menuju lokasi antar.
                    Tekan ini hanya setelah barang benar-benar Anda bawa; penekanan tersebut menandai barang
                    sudah diambil sehingga toko tidak bisa lagi membatalkan itemnya sendiri.
                  </p>
                  </div>
                  <div>
                    <h4 className="font-bold text-slate-900 mb-1">
                      C. Barang Dibatalkan Toko Saat Anda Berangkat
                    </h4>
                    <p className="text-slate-600 leading-relaxed text-sm">
                      Pada pesanan dari beberapa toko, salah satu toko boleh membatalkan barangnya selama Anda
                      belum menekan <strong>&quot;Ambil &amp; Mulai Antar&quot;</strong>. Jika semua toko
                      lainnya sudah siap, Anda otomatis mendapat pesan WA terbaru berisi daftar barang aktif
                      tersisa dan tautan ambil barang supaya tidak perlu bolak-balik. Daftar tugas, tagihan, dan
                      upah Anda ikut menyesuaikan otomatis; bila <strong>semua toko batal</strong>, pesanan
                      berhenti dan Anda tidak perlu mengantar. Bila pembatalan terjadi setelah Anda berangkat,
                      hubungi Admin untuk penyelesaian kas.
                    </p>
                  </div>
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
              Penyerahan Barang &amp; Pembayaran Pembeli
            </h2>
            <div className="grid gap-4 pl-0 sm:pl-11">
              <div className="bg-slate-50 p-4 sm:p-6 rounded-2xl sm:rounded-3xl flex items-start gap-3 sm:gap-4">
                <MapPin className="w-6 h-6 text-slate-400 shrink-0 mt-1" />
                <div>
                  <h4 className="font-bold text-slate-900 mb-2">COD vs QRIS Lunas</h4>
                  <ul className="list-disc ml-5 text-slate-600 leading-relaxed text-sm space-y-1.5">
                    <li>
                      <strong>Pesanan COD:</strong> Tagihkan tunai sesuai nominal{' '}
                      <strong>Total Pembayaran</strong> (harga barang + ongkir pada pesanan tersebut) kepada
                      pembeli.
                    </li>
                    <li>
                      <strong>Pesanan QRIS:</strong> Pembeli <strong>tidak perlu ditagih tunai</strong> karena
                      sudah lunas via QRIS (penggantian modal belanja Anda otomatis masuk ke rekap tutup
                      buku).
                    </li>
                    <li>
                      Setelah barang diterima warga, tekan tombol{' '}
                      <strong>&quot;Barang Diserahkan&quot;</strong> di dasbor atau tautan WhatsApp.
                    </li>
                  </ul>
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
              Kas Awal, Upah &amp; Tutup Buku Pukul 16:00 WIB
            </h2>
            <div className="grid gap-4 pl-0 sm:pl-11">
              <div className="bg-orange-50 p-4 sm:p-6 rounded-2xl sm:rounded-3xl border border-orange-100">
                <div className="flex items-center gap-2 mb-3">
                  <Wallet className="w-5 h-5 text-orange-600 shrink-0" />
                  <h4 className="font-bold text-orange-900">Aturan Keuangan Kurir PAWON</h4>
                </div>
                <ul className="list-disc ml-5 text-orange-900/90 leading-relaxed text-sm space-y-1.5">
                  <li>
                    <strong>Kas Awal Harian:</strong> Modal operasional standar <strong>Rp100.000</strong> per
                    hari. Jika belanja melebihi Rp100.000, Anda dapat menalangi sementara dan sistem otomatis
                    menghitung selisihnya.
                  </li>
                  <li>
                    <strong>Rincian Ongkir Dasar Rp6.000:</strong> Untuk satu padukuhan dekat,{' '}
                    <strong>Rp4.000</strong> menjadi upah kurir dan <strong>Rp2.000</strong> masuk kas Kalurahan.
                    Jika pesanan melibatkan lebih dari satu padukuhan atau jarak jauh melewati batas gratis,
                    kelebihan ongkir menyesuaikan hitungan otomatis sistem.
                  </li>
                  <li>
                    <strong>Tutup Buku 16:00 WIB &amp; Batas 48 Jam:</strong> Setiap pukul{' '}
                    <strong>16:00 WIB</strong>, rekap harian otomatis tercatat (setor kas Kalurahan atau
                    penggantian/refill talangan &amp; QRIS). Tagihan tutup buku wajib diselesaikan bersama
                    Admin maksimal <strong>48 jam</strong> agar akun tetap aktif di antrean order.
                  </li>
                </ul>
              </div>
              <div className="bg-slate-50 p-4 sm:p-5 rounded-2xl sm:rounded-3xl flex items-start gap-3">
                <CheckSquare className="w-5 h-5 text-green-600 shrink-0 mt-0.5" />
                <p className="text-slate-600 text-sm leading-relaxed">
                  Pantau ringkasan <strong>Kas Awal</strong>, <strong>Upah</strong>, dan{' '}
                  <strong>Tagihan Tutup Buku</strong> kapan saja di bagian atas Dasbor Kurir.
                </p>
              </div>
              <div className="bg-blue-50 p-4 sm:p-5 rounded-2xl sm:rounded-3xl border border-blue-100 flex items-start gap-3">
                <BellRing className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
                <p className="text-blue-900 text-sm leading-relaxed">
                  <strong>Suara Notif &amp; Notif HP:</strong> Nyalakan tombol <strong>Suara Notif</strong> di
                  atas Dasbor Kurir agar berbunyi saat tugas baru masuk selama halaman terbuka, dan{' '}
                  <strong>Notif HP</strong> agar tetap masuk saat layar mati. Khusus pengguna{' '}
                  <strong>iPhone/iPad</strong>, buka PAWON di Safari lalu pilih{' '}
                  <strong>Bagikan &rarr; Tambah ke Layar Utama</strong> dulu supaya tombol Notif HP muncul.
                </p>
              </div>
            </div>
          </section>
        </div>

        <div className="mt-16 pt-8 border-t border-slate-100 flex flex-col md:flex-row items-center justify-between gap-6">
          <p className="text-sm font-bold text-slate-500">
            Ada kendala saat pengantaran? Hubungi Admin lewat tombol Hubungi Admin (WA) di bagian bawah halaman
            utama.
          </p>
          <Link
            href="/kurir"
            className="px-8 py-4 bg-slate-900 text-white font-black rounded-2xl hover:bg-slate-800 transition-colors shadow-lg active:scale-95 text-center w-full md:w-auto flex items-center justify-center gap-2"
          >
            <Map className="w-5 h-5" /> Buka Dasbor Kurir
          </Link>
        </div>
      </div>
    </div>
  )
}
