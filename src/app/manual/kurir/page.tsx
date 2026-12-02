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

      <div className="bg-white rounded-[3rem] p-8 md:p-12 shadow-xl border border-slate-100">
        <div className="mb-12 border-b border-slate-100 pb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 bg-orange-100 text-orange-600 rounded-3xl mb-6">
            <Bike className="w-8 h-8" />
          </div>
          <h1 className="text-3xl md:text-5xl font-black text-slate-900 mb-4 tracking-tighter">
            Panduan Kurir Desa
          </h1>
          <p className="text-lg text-slate-500 font-medium">
            Prosedur penerimaan tugas, pengantaran 1-link, kas awal, dan tutup buku harian di PAWON
            Pondokrejo.
          </p>
        </div>

        <div className="space-y-12">
          {/* Section 1 */}
          <section>
            <h2 className="text-2xl font-black text-slate-900 mb-6 flex items-center gap-3">
              <span className="w-8 h-8 rounded-full bg-slate-900 text-white flex items-center justify-center text-sm">
                1
              </span>
              Akses Portal Kurir &amp; Status Aktif (/kurir)
            </h2>
            <div className="grid gap-4 pl-11">
              <div className="bg-slate-50 p-6 rounded-3xl flex items-start gap-4">
                <LogIn className="w-6 h-6 text-slate-400 flex-shrink-0 mt-1" />
                <div>
                  <h4 className="font-bold text-slate-900 mb-2">Masuk &amp; Aktifkan Status Siaga</h4>
                  <p className="text-slate-600 leading-relaxed text-sm">
                    Buka halaman <strong>Kurir</strong> (<code>/kurir</code>), masukkan Nomor WhatsApp terdaftar
                    dan PIN Anda. Aktifkan saklar <strong>Status Saya</strong> lalu tekan{' '}
                    <strong>Simpan Status</strong> agar Anda masuk ke giliran antrean order otomatis
                    (<em>Round-Robin</em>). Matikan saklar saat sedang istirahat.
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
              Alur Penjemputan &amp; Pengantaran (1-Link)
            </h2>
            <div className="grid gap-4 pl-11">
              <div className="bg-slate-50 p-6 rounded-3xl flex items-start gap-4">
                <Package className="w-6 h-6 text-slate-400 flex-shrink-0 mt-1" />
                <div className="space-y-3">
                  <div>
                    <h4 className="font-bold text-slate-900 mb-1">A. Terima / Tolak Tugas Baru</h4>
                    <p className="text-slate-600 leading-relaxed text-sm">
                      Saat sistem menawarkan order via WhatsApp dan tab <strong>Tugas Aktif</strong>, tekan{' '}
                      <strong>&quot;Terima Order&quot;</strong> (atau <strong>&quot;Tolak Order&quot;</strong>{' '}
                      jika berhalangan). Penawaran yang tidak direspons melewati batas waktu antrean akan
                      otomatis dialihkan ke kurir berikutnya.
                    </p>
                  </div>
                  <div>
                    <h4 className="font-bold text-slate-900 mb-1">
                      B. Bayar ke Penjual &amp; Tekan &quot;Ambil &amp; Mulai Antar ke Pembeli&quot;
                    </h4>
                    <p className="text-slate-600 leading-relaxed text-sm">
                      Datangi lapak penjual, bayar harga barang secara tunai menggunakan{' '}
                      <strong>Kas Awal / Talangan</strong>, lalu tekan tombol{' '}
                      <strong>&quot;Ambil &amp; Mulai Antar ke Pembeli&quot;</strong> (cukup 1 langkah). Sistem
                      otomatis memberi tahu pembeli bahwa kurir sedang dalam perjalanan.
                    </p>
                  </div>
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
              Penyerahan Barang &amp; Pembayaran Pembeli
            </h2>
            <div className="grid gap-4 pl-11">
              <div className="bg-slate-50 p-6 rounded-3xl flex items-start gap-4">
                <MapPin className="w-6 h-6 text-slate-400 flex-shrink-0 mt-1" />
                <div>
                  <h4 className="font-bold text-slate-900 mb-2">COD vs QRIS Lunas</h4>
                  <ul className="list-disc ml-5 text-slate-600 leading-relaxed text-sm space-y-1.5">
                    <li>
                      <strong>Pesanan COD:</strong> Tagihkan tunai sesuai nominal{' '}
                      <strong>Total Pembayaran</strong> (harga barang + ongkir Rp6.000) kepada pembeli.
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
            <h2 className="text-2xl font-black text-slate-900 mb-6 flex items-center gap-3">
              <span className="w-8 h-8 rounded-full bg-slate-900 text-white flex items-center justify-center text-sm">
                4
              </span>
              Kas Awal, Upah &amp; Tutup Buku Pukul 16:00 WIB
            </h2>
            <div className="grid gap-4 pl-11">
              <div className="bg-orange-50 p-6 rounded-3xl border border-orange-100">
                <div className="flex items-center gap-2 mb-3">
                  <Wallet className="w-5 h-5 text-orange-600" />
                  <h4 className="font-bold text-orange-900">Aturan Keuangan Kurir PAWON</h4>
                </div>
                <ul className="list-disc ml-5 text-orange-900/90 leading-relaxed text-sm space-y-1.5">
                  <li>
                    <strong>Kas Awal Harian:</strong> Modal operasional standar <strong>Rp100.000</strong> per
                    hari. Jika belanja melebihi Rp100.000, Anda dapat menalangi sementara dan sistem otomatis
                    menghitung selisihnya.
                  </li>
                  <li>
                    <strong>Rincian Ongkir Rp6.000:</strong> <strong>Rp4.000</strong> menjadi upah kurir dan{' '}
                    <strong>Rp2.000</strong> masuk kas Kalurahan.
                  </li>
                  <li>
                    <strong>Tutup Buku 16:00 WIB &amp; Batas 48 Jam:</strong> Setiap pukul{' '}
                    <strong>16:00 WIB</strong>, rekap harian otomatis tercatat (setor kas Kalurahan atau
                    penggantian/refill talangan &amp; QRIS). Tagihan tutup buku wajib diselesaikan bersama
                    Admin maksimal <strong>48 jam</strong> agar akun tetap aktif di antrean order.
                  </li>
                </ul>
              </div>
              <div className="bg-slate-50 p-5 rounded-3xl flex items-start gap-3">
                <CheckSquare className="w-5 h-5 text-green-600 flex-shrink-0 mt-0.5" />
                <p className="text-slate-600 text-sm leading-relaxed">
                  Pantau ringkasan <strong>Kas Awal</strong>, <strong>Upah</strong>, dan{' '}
                  <strong>Tagihan Tutup Buku</strong> kapan saja di bagian atas Dasbor Kurir.
                </p>
              </div>
            </div>
          </section>
        </div>

        <div className="mt-16 pt-8 border-t border-slate-100 flex flex-col md:flex-row items-center justify-between gap-6">
          <p className="text-sm font-bold text-slate-500">
            Terima kasih telah menjadi penggerak ekonomi warga Pondokrejo!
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
