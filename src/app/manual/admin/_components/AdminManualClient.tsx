'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import {
  ArrowLeft,
  UserCog,
  Settings,
  ShieldCheck,
  LayoutDashboard,
  Wallet,
  QrCode,
  ClipboardList,
  MapPin,
  Power,
  Activity,
  Lock,
  Loader2,
  Store,
  BellRing,
} from 'lucide-react'
import { verifyAdminSession } from '@/app/actions/admin'

export default function AdminManualClient() {
  const [status, setStatus] = useState<'checking' | 'authorized' | 'unauthorized'>('checking')

  useEffect(() => {
    const savedToken = localStorage.getItem('pawon_admin_session')
    if (!savedToken) {
      setStatus('unauthorized')
      return
    }
    verifyAdminSession(savedToken)
      .then((res) => {
        setStatus(res.valid ? 'authorized' : 'unauthorized')
      })
      .catch(() => setStatus('unauthorized'))
  }, [])

  if (status === 'checking') {
    return (
      <div className="min-h-[60dvh] flex items-center justify-center p-6">
        <Loader2 className="w-8 h-8 animate-spin text-[var(--vibe-text-muted)]" />
      </div>
    )
  }

  if (status === 'unauthorized') {
    return (
      <div className="container mx-auto px-4 py-16 max-w-md">
        <div className="bg-[var(--vibe-surface)] rounded-3xl p-6 sm:p-8 border border-[var(--vibe-border)] text-center">
          <div className="w-14 h-14 rounded-2xl bg-[var(--vibe-surface-sub)] text-[var(--vibe-text-main)] flex items-center justify-center mx-auto mb-4">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-black text-[var(--vibe-text-main)] mb-2">
            Halaman Khusus Admin
          </h1>
          <p className="text-sm text-[var(--vibe-text-sub)] leading-relaxed mb-6">
            Panduan operasional ini tidak ditampilkan untuk umum. Silakan masuk terlebih dahulu melalui Panel
            Admin Kalurahan Pondokrejo.
          </p>
          <div className="flex flex-col gap-2">
            <Link
              href="/admin"
              className="w-full py-3 rounded-xl bg-[var(--vibe-accent-1)] text-white text-sm font-black hover:opacity-95 transition-opacity"
            >
              Masuk Panel Admin
            </Link>
            <Link
              href="/"
              className="w-full py-3 rounded-xl bg-[var(--vibe-surface-sub)] text-[var(--vibe-text-sub)] text-sm font-bold hover:text-[var(--vibe-text-main)] transition-colors"
            >
              Kembali ke Beranda
            </Link>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="container mx-auto px-4 py-12 max-w-4xl">
      <Link href="/admin" className="inline-flex items-center gap-2 text-green-700 font-bold mb-8 hover:underline">
        <ArrowLeft className="w-4 h-4" /> Kembali ke Dasbor Admin
      </Link>

      <div className="bg-slate-900 rounded-[2rem] sm:rounded-[3rem] p-5 sm:p-8 md:p-12 border border-slate-800 text-white">
        <div className="mb-8 sm:mb-12 border-b border-slate-800 pb-6 sm:pb-8">
          <div className="inline-flex items-center justify-center w-14 h-14 sm:w-16 sm:h-16 bg-white/10 text-white rounded-2xl sm:rounded-3xl mb-4 sm:mb-6">
            <UserCog className="w-7 h-7 sm:w-8 sm:h-8" />
          </div>
          <h1 className="text-2xl sm:text-3xl md:text-5xl font-black text-white mb-3 sm:mb-4 tracking-tighter">
            Panduan Admin Kalurahan
          </h1>
          <p className="text-base sm:text-lg text-slate-400 font-medium">
            Buku saku pengoperasian Pusat Kendali Admin PAWON (<code>/admin</code>) dengan 8 tab langsung tanpa
            aplikasi tambahan.
          </p>
        </div>

        <div className="space-y-8 sm:space-y-12">
          {/* Section 1 */}
          <section>
            <h2 className="text-lg sm:text-2xl font-black text-white mb-4 sm:mb-6 flex items-center gap-3">
              <span className="w-8 h-8 rounded-full bg-green-600 text-white flex items-center justify-center text-sm shrink-0">
                1
              </span>
              Akses &amp; 8 Tab Pusat Kendali (/admin)
            </h2>
            <div className="grid gap-4 pl-0 sm:pl-11">
              <div className="bg-slate-800/50 p-4 sm:p-6 rounded-2xl sm:rounded-3xl flex items-start gap-3 sm:gap-4">
                <LayoutDashboard className="w-6 h-6 text-slate-400 shrink-0 mt-1" />
                <div className="space-y-3">
                  <p className="text-slate-300 leading-relaxed text-sm">
                    Masuk ke <strong>/admin</strong> memakai <strong>PIN Admin</strong>. Sesi tersimpan selama{' '}
                    <strong>14 hari</strong> di perangkat yang sama. Semua operasional dikelola langsung lewat 8
                    tab:
                  </p>
                  <ul className="list-disc ml-5 text-slate-300 text-sm space-y-1.5">
                    <li>
                      <strong>Pesanan:</strong> Verifikasi QRIS, pantau klaim transfer, penunjukan kurir langsung,
                      dan penyelesaian refund.
                    </li>
                    <li>
                      <strong>Keuangan Kurir:</strong> Rekonsiliasi kas harian tutup buku pukul{' '}
                      <strong>16:00 WIB</strong>, talangan, dan pemulihan akun kurir terblokir.
                    </li>
                    <li>
                      <strong>Mitra &amp; Warga:</strong> Verifikasi penjual/kurir baru, kelola padukuhan, data
                      warga, ekspor CSV, dan moderasi ulasan.
                    </li>
                    <li>
                      <strong>Peta UMKM:</strong> Pemetaan titik koordinat GPS lapak di batas wilayah Pondokrejo.
                    </li>
                    <li>
                      <strong>Katalog &amp; Kategori:</strong> Kelola produk (termasuk potong foto rasio 1:1),
                      jasa, stok, dan kategori aktif.
                    </li>
                    <li>
                      <strong>Konten &amp; Banner, Inkubator UMKM, Pengaturan &amp; QRIS:</strong> Atur banner,
                      kabar kalurahan, QRIS statis, nomor WhatsApp Admin 2, ongkir, jam operasional, dan log
                      aktivitas.
                    </li>
                  </ul>
                </div>
              </div>
              <div className="bg-amber-900/25 p-4 sm:p-6 rounded-2xl sm:rounded-3xl border border-amber-700/50 flex items-start gap-3 sm:gap-4">
                <Power className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                <p className="text-amber-100/90 leading-relaxed text-sm">
                  Tombol <strong>Tutup Serentak PAWON</strong> di header Admin menutup checkout pesanan baru secara
                  instan (misal saat libur atau kendala cuaca) tanpa memutus pesanan yang sedang diantar.
                </p>
              </div>
            </div>
          </section>

          {/* Section 2 */}
          <section>
            <h2 className="text-lg sm:text-2xl font-black text-white mb-4 sm:mb-6 flex items-center gap-3">
              <span className="w-8 h-8 rounded-full bg-green-600 text-white flex items-center justify-center text-sm shrink-0">
                2
              </span>
              Alur Pembelian dari Awal sampai Selesai (Termasuk Banyak Toko)
            </h2>
            <div className="grid gap-4 pl-0 sm:pl-11">
              <div className="bg-slate-800/50 p-4 sm:p-6 rounded-2xl sm:rounded-3xl flex items-start gap-3 sm:gap-4">
                <Store className="w-6 h-6 text-slate-400 shrink-0 mt-1" />
                <div className="space-y-3 text-slate-300 leading-relaxed text-sm">
                  <p className="font-bold text-white">
                    Ringkasan perjalanan 1 pesanan supaya Admin tidak salah menindak:
                  </p>
                  <ul className="list-disc ml-5 space-y-2">
                    <li>
                      <strong>1. Pembeli pesan (1 toko atau gabungan banyak toko):</strong> Secara sistem bebas
                      jumlah toko dalam 1 pesanan, tetapi untuk makanan paling nyaman <strong>2–3 toko</strong>{' '}
                      agar tetap cepat dan hangat. Ongkir dihitung per padukuhan berbeda (standar{' '}
                      <code>Rp6.000</code>, berhenti di batas maksimal default <code>Rp20.000</code> mulai 4
                      padukuhan berbeda) ditambah jarak bila jauh atau di luar Pondokrejo. Beberapa toko di 1
                      padukuhan yang sama tetap dihitung 1 ongkir.
                    </li>
                    <li>
                      <strong>2. Pembayaran COD vs QRIS:</strong> Pesanan <strong>COD</strong> langsung masuk ke
                      penjual dan antrean kurir. Pesanan <strong>QRIS</strong> menunggu Admin memeriksa uang
                      masuk dulu, baru diteruskan ke penjual dan kurir.
                    </li>
                    <li>
                      <strong>3. Penjual menerima pesan sesuai tokonya sendiri:</strong> Tiap toko mendapat 1
                      pesan WhatsApp yang hanya berisi barang milik tokonya (termasuk bila 1 pemilik punya 2 toko
                      dengan nomor WA yang sama, tetap masuk 2 pesan berbeda).
                    </li>
                    <li>
                      <strong>4. Tombol Siap &amp; Batal hanya berlaku untuk toko itu:</strong> Bila 1 toko
                      kehabisan stok atau tutup, toko tersebut cukup menekan <strong>Batalkan</strong> dan mengisi
                      alasan singkat. <strong>Barang dari toko lain tetap jalan dan tidak ikut batal.</strong>{' '}
                      Pembatalan oleh penjual otomatis tertutup begitu kurir sudah mengambil barang dan mulai
                      mengantar.
                    </li>
                    <li>
                      <strong>5. Kapan kurir disuruh jalan menjemput?</strong> Pada pesanan gabungan, jika 1 toko
                      sudah klik siap sementara toko lain belum, sistem menunggu dulu agar pesan WhatsApp tidak
                      menumpuk. Begitu semua toko aktif sudah siap (atau toko terakhir yang belum siap membatalkan
                      barangnya), kurir otomatis mendapat pesan untuk mengambil barang yang tersisa.
                    </li>
                    <li>
                      <strong>6. Jika semua toko batal:</strong> Pesanan ikut batal penuh. Kalau{' '}
                      <strong>QRIS sudah dibayar</strong>, nominal pengembalian dana otomatis masuk daftar
                      refund Admin. Kalau <strong>COD atau QRIS belum dibayar</strong>, tidak ada pesan
                      pengembalian dana ke pembeli.
                    </li>
                    <li>
                      <strong>7. Kurir menerima tugas &amp; mengantar:</strong> Selama kurir belum menekan{' '}
                      <strong>Terima</strong>, nomor WA kurir belum tampil di halaman pembeli agar pembeli tidak
                      salah menghubungi kurir yang mungkin masih berganti. Setelah barang diserahkan, pembeli
                      menekan selesai di halaman lacak (atau selesai otomatis sesuai batas jam).
                    </li>
                    <li>
                      <strong>8. Jika ada toko lama tidak merespons:</strong> Pada pesanan gabungan, jika ada
                      toko yang sudah siap lalu toko lain diam melewati batas waktu otomatis (48 jam), sistem hanya
                      membatalkan barang milik toko yang diam; barang toko yang sudah siap tetap dilanjutkan.
                    </li>
                  </ul>
                </div>
              </div>
              <div className="bg-slate-800/40 p-4 sm:p-5 rounded-2xl sm:rounded-3xl flex items-start gap-3">
                <ClipboardList className="w-5 h-5 text-slate-400 shrink-0 mt-0.5" />
                <p className="text-slate-300 leading-relaxed text-sm">
                  <strong>Catatan saat Admin mengaktifkan kembali pesanan batal:</strong> Jika suatu pesanan
                  sempat batal lalu Admin mengubah statusnya menjadi aktif lagi dari tab{' '}
                  <strong>Pesanan</strong>, tulisan alasan batal lama otomatis dibersihkan supaya tidak
                  membingungkan.
                </p>
              </div>
            </div>
          </section>

          {/* Section 3 */}
          <section>
            <h2 className="text-lg sm:text-2xl font-black text-white mb-4 sm:mb-6 flex items-center gap-3">
              <span className="w-8 h-8 rounded-full bg-green-600 text-white flex items-center justify-center text-sm shrink-0">
                3
              </span>
              Verifikasi QRIS, Klaim Transfer &amp; Refund
            </h2>
            <div className="grid gap-4 pl-0 sm:pl-11">
              <div className="bg-slate-800/50 p-4 sm:p-6 rounded-2xl sm:rounded-3xl flex items-start gap-3 sm:gap-4">
                <QrCode className="w-6 h-6 text-slate-400 shrink-0 mt-1" />
                <ul className="list-disc ml-5 text-slate-300 leading-relaxed text-sm space-y-2">
                  <li>
                    <strong>Nomor WhatsApp Admin 2 (Konfirmasi QRIS):</strong> Isi di tab{' '}
                    <strong>Pengaturan &amp; QRIS</strong> dengan nomor berbeda dari pengirim utama agar pesan
                    verifikasi QRIS dan refund berbunyi di HP Admin.
                  </li>
                  <li>
                    <strong>Klaim Transfer &amp; Batas 20 Menit:</strong> Pesanan QRIS belum lunas mendapat 1x
                    pengingat pada menit ke-10 dan batal otomatis pada menit ke-20. Jika pembeli menekan tombol
                    darurat transfer, badge <strong>Klaim Transfer</strong> muncul di daftar Pesanan. Segera cek
                    mutasi sebelum menit ke-20.
                  </li>
                  <li>
                    <strong>Dana Masuk Terlambat &amp; Refund Sebagian:</strong> Bila dana QRIS masuk setelah
                    pesanan batal, gunakan opsi <strong>Dana Masuk (Masuk Daftar Refund)</strong> atau lanjutkan
                    pesanan bila masih memungkinkan. Untuk pembatalan sebagian oleh salah satu toko pada order
                    multi-toko, nominal refund dihitung otomatis dan bisa ditandai selesai refund meski pesanan
                    utama tetap berjalan atau sudah selesai.
                  </li>
                  <li>
                    <strong>Tombol Chat WA di Halaman Pembeli:</strong> Selama pesanan QRIS{' '}
                    <strong>belum lunas</strong>, tombol konfirmasi di halaman lacak mengarah ke{' '}
                    <strong>WA Admin 2</strong>. Untuk pesanan COD, QRIS yang sudah lunas, pesanan batal, atau
                    tanya pengembalian dana, halaman lacak menampilkan tombol{' '}
                    <strong>Chat Admin PAWON</strong> yang mengarah ke <strong>WA Admin utama</strong>.
                  </li>
                </ul>
              </div>
            </div>
          </section>

          {/* Section 4 */}
          <section>
            <h2 className="text-lg sm:text-2xl font-black text-white mb-4 sm:mb-6 flex items-center gap-3">
              <span className="w-8 h-8 rounded-full bg-green-600 text-white flex items-center justify-center text-sm shrink-0">
                4
              </span>
              Penugasan Kurir, Padukuhan &amp; Ongkir Jarak
            </h2>
            <div className="grid gap-4 pl-0 sm:pl-11">
              <div className="bg-slate-800/50 p-4 sm:p-6 rounded-2xl sm:rounded-3xl flex items-start gap-3 sm:gap-4">
                <MapPin className="w-6 h-6 text-slate-400 shrink-0 mt-1" />
                <ul className="list-disc ml-5 text-slate-300 leading-relaxed text-sm space-y-2">
                  <li>
                    <strong>Lengkapi Dusun &amp; GPS Mitra:</strong> Saat memverifikasi kurir atau UMKM di tab{' '}
                    <strong>Mitra &amp; Warga</strong> dan <strong>Peta UMKM</strong>, pastikan padukuhan dan titik
                    koordinat terisi agar antrean kurir zona dekat (1,5 km) dan hitungan ongkir berjalan akurat.
                  </li>
                  <li>
                    <strong>Tunjuk Kurir Langsung:</strong> Order COD otomatis masuk antrean kurir. Admin dapat
                    menunjuk kurir tertentu langsung dari tab <strong>Pesanan</strong> bila diperlukan, termasuk
                    jika seluruh kurir sempat tidak aktif.
                  </li>
                  <li>
                    <strong>Faktor Jalan Desa (×):</strong> Pada tab <strong>Pengaturan &amp; QRIS</strong>,
                    sesuaikan tarif dasar (<code>Rp6.000</code> = <code>Rp4.000</code> upah kurir +{' '}
                    <code>Rp2.000</code> kas Kalurahan), batas km gratis, biaya tambahan per km, dan{' '}
                    <strong>Faktor Jalan Desa (×)</strong> (standar <code>1,30</code>) untuk memperkirakan jarak
                    jalan nyata dari garis lurus peta.
                  </li>
                </ul>
              </div>
              <div className="bg-slate-800/50 p-4 sm:p-6 rounded-2xl sm:rounded-3xl flex items-start gap-3 sm:gap-4">
                <ClipboardList className="w-6 h-6 text-slate-400 shrink-0 mt-1" />
                <p className="text-slate-300 leading-relaxed text-sm">
                  <strong>Konfirmasi Pesanan Tanpa Kurir:</strong> Bila Admin hendak menandai selesai pesanan
                  produk yang belum memiliki kurir, sistem menampilkan konfirmasi peringatan agar tidak terjadi
                  penutupan transaksi secara tidak sengaja.
                </p>
              </div>
            </div>
          </section>

          {/* Section 5 */}
          <section>
            <h2 className="text-lg sm:text-2xl font-black text-white mb-4 sm:mb-6 flex items-center gap-3">
              <span className="w-8 h-8 rounded-full bg-green-600 text-white flex items-center justify-center text-sm shrink-0">
                5
              </span>
              Notifikasi Suara &amp; Notifikasi HP
            </h2>
            <div className="grid gap-4 pl-0 sm:pl-11">
              <div className="bg-slate-800/50 p-4 sm:p-6 rounded-2xl sm:rounded-3xl flex items-start gap-3 sm:gap-4">
                <BellRing className="w-6 h-6 text-slate-400 shrink-0 mt-1" />
                <ul className="list-disc ml-5 text-slate-300 leading-relaxed text-sm space-y-2">
                  <li>
                    <strong>Suara Notif (halaman terbuka):</strong> Tersedia di bagian atas Panel Admin, Portal
                    Penjual (<code>/lapak</code>), Portal Kurir (<code>/kurir</code>), dan halaman lacak
                    pembeli. Klik sekali untuk menyalakan bunyi pendek saat ada pesanan atau tugas baru masuk.
                  </li>
                  <li>
                    <strong>Notif HP (layar mati / aplikasi ditutup):</strong> Klik tombol{' '}
                    <strong>Notif HP</strong> lalu pilih Izinkan di browser supaya pemberitahuan tetap masuk
                    meski HP sedang dikantongi.
                  </li>
                  <li>
                    <strong>Khusus iPhone / iPad:</strong> Pembeli, penjual, kurir, maupun admin harus membuka
                    PAWON di Safari lalu memilih <strong>Bagikan &rarr; Tambah ke Layar Utama</strong> dulu agar
                    tombol Notif HP muncul. Bila belum dipasang, tombol kecil <strong>iOS</strong> akan tampil
                    sebagai pengingat singkat.
                  </li>
                  <li>
                    <strong>Muat ulang otomatis:</strong> Daftar pesanan di Portal Penjual dan Kurir memperbarui
                    diri sendiri tiap <strong>20 detik</strong>, dan Panel Admin tiap <strong>30 detik</strong>,
                    tanpa menghabiskan kuota WhatsApp.
                  </li>
                </ul>
              </div>
            </div>
          </section>

          {/* Section 6 */}
          <section>
            <h2 className="text-lg sm:text-2xl font-black text-white mb-4 sm:mb-6 flex items-center gap-3">
              <span className="w-8 h-8 rounded-full bg-green-600 text-white flex items-center justify-center text-sm shrink-0">
                6
              </span>
              Tutup Buku Kurir 16:00 WIB &amp; Keamanan
            </h2>
            <div className="grid gap-4 pl-0 sm:pl-11">
              <div className="bg-slate-800/50 p-4 sm:p-6 rounded-2xl sm:rounded-3xl flex items-start gap-3 sm:gap-4">
                <Wallet className="w-6 h-6 text-slate-400 shrink-0 mt-1" />
                <p className="text-slate-300 leading-relaxed text-sm">
                  Setiap pukul <strong>16:00 WIB</strong>, tab <strong>Keuangan Kurir</strong> merekap kas harian.
                  Pilih <strong>Bayar Refill &amp; Lanjut Kas</strong> bila modal <code>Rp100.000</code> tetap
                  dibawa kurir untuk besok, atau <strong>Terima Penuh &amp; Reset</strong> bila seluruh kas
                  dikembalikan hari ini. Cukup pilih salah satu opsi sesuai kondisi uang fisik. Akun kurir dengan
                  tagihan lewat <strong>48 jam</strong> otomatis tertahan dari antrean sampai diselesaikan.
                </p>
              </div>
              <div className="bg-slate-800/50 p-4 sm:p-6 rounded-2xl sm:rounded-3xl flex items-start gap-3 sm:gap-4">
                <Activity className="w-6 h-6 text-slate-400 shrink-0 mt-1" />
                <p className="text-slate-300 leading-relaxed text-sm">
                  Pantau jejak tindakan operasional di panel <strong>Log Aktivitas &amp; IP</strong> pada tab{' '}
                  <strong>Pengaturan &amp; QRIS</strong>. Untuk menghemat kuota pesan WhatsApp, biarkan{' '}
                  <strong>Log WhatsApp ke Admin</strong> nonaktif kecuali sedang memeriksa transaksi secara khusus.
                </p>
              </div>
              <div className="bg-green-900/30 p-4 sm:p-6 rounded-2xl sm:rounded-3xl border border-green-800/50">
                <div className="flex items-center gap-2 mb-2">
                  <ShieldCheck className="w-5 h-5 text-green-400 shrink-0" />
                  <h4 className="font-bold text-green-400">Hapus Data Tetap Aman untuk Riwayat</h4>
                </div>
                <p className="text-green-100/80 leading-relaxed text-sm">
                  Penghapusan produk, jasa, atau mitra yang pernah memiliki pesanan akan mempertahankan arsip nama
                  pada riwayat transaksi lama. Tetap periksa ulang sebelum menghapus data.
                </p>
              </div>
              <div className="bg-slate-800/40 p-4 sm:p-5 rounded-2xl sm:rounded-3xl flex items-start gap-3">
                <Settings className="w-5 h-5 text-slate-400 shrink-0 mt-0.5" />
                <p className="text-slate-300 leading-relaxed text-sm">
                  <strong>Catatan Verifikasi Pendaftar:</strong> Warga yang mendaftar menjadi kurir atau penjual
                  tampil sebagai belum diverifikasi di tab <strong>Mitra &amp; Warga</strong>. Aktifkan status
                  verifikasi setelah data dan titik lokasi diperiksa agar mitra dapat masuk ke portalnya.
                </p>
              </div>
            </div>
          </section>
        </div>

        <div className="mt-12 sm:mt-16 pt-6 sm:pt-8 border-t border-slate-800 flex flex-col md:flex-row items-center justify-between gap-6">
          <p className="text-sm font-bold text-slate-500">
            Panduan Pusat Kendali PAWON Kalurahan Pondokrejo
          </p>
          <Link
            href="/admin"
            className="px-8 py-4 bg-white text-slate-900 font-black rounded-2xl hover:bg-slate-200 transition-colors active:scale-95 text-center w-full md:w-auto flex items-center justify-center gap-2"
          >
            <LayoutDashboard className="w-5 h-5" /> Kembali ke Admin
          </Link>
        </div>
      </div>
    </div>
  )
}
