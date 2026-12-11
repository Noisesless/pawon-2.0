'use client'

import { MapPin, Printer, Users } from 'lucide-react'
import { buildDusunReport, DusunReportOrder } from '@/lib/dusunReport'

interface Props {
  orders: DusunReportOrder[]
}

export default function AdminDusunPrintReport({ orders }: Props) {
  const report = buildDusunReport(orders)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MapPin className="w-4 h-4 text-[var(--vibe-accent-1)]" />
          <h3 className="text-sm font-black">Monitoring Penjualan per Padukuhan</h3>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="print:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-xs font-bold hover:opacity-90"
        >
          <Printer className="w-3.5 h-3.5" />
          Cetak Laporan Padukuhan
        </button>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-[var(--vibe-border)] bg-[var(--vibe-surface)]">
        <table className="w-full text-left text-xs">
          <thead className="bg-[var(--vibe-surface-sub)] text-[var(--vibe-text-sub)] font-bold">
            <tr>
              <th className="px-3 py-2.5">Padukuhan</th>
              <th className="px-3 py-2.5 text-right">Order</th>
              <th className="px-3 py-2.5 text-right">Selesai</th>
              <th className="px-3 py-2.5 text-right">Batal</th>
              <th className="px-3 py-2.5 text-right">Pelanggan</th>
              <th className="px-3 py-2.5 text-right">Omzet</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--vibe-border)]">
            {report.byDusun.map((row) => (
              <tr key={row.padukuhan}>
                <td className="px-3 py-2 font-bold">{row.padukuhan}</td>
                <td className="px-3 py-2 text-right">{row.orderCount}</td>
                <td className="px-3 py-2 text-right">{row.completedCount}</td>
                <td className="px-3 py-2 text-right">{row.cancelledCount}</td>
                <td className="px-3 py-2 text-right">{row.uniqueCustomers}</td>
                <td className="px-3 py-2 text-right font-bold">
                  Rp{row.omzet.toLocaleString('id-ID')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4 text-[var(--vibe-accent-1)]" />
          <h4 className="text-xs font-black">Pesanan Pelanggan per Hari (20 Terbaru)</h4>
        </div>
        <div className="overflow-x-auto rounded-2xl border border-[var(--vibe-border)] bg-[var(--vibe-surface)]">
          <table className="w-full text-left text-xs">
            <thead className="bg-[var(--vibe-surface-sub)] text-[var(--vibe-text-sub)] font-bold">
              <tr>
                <th className="px-3 py-2">Tanggal</th>
                <th className="px-3 py-2">Pelanggan</th>
                <th className="px-3 py-2">Padukuhan</th>
                <th className="px-3 py-2 text-right">Jml Order</th>
                <th className="px-3 py-2 text-right">Total Belanja</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--vibe-border)]">
              {report.customerDaily.slice(0, 20).map((row) => (
                <tr key={`${row.dateWib}-${row.customerPhone}`}>
                  <td className="px-3 py-2">{row.dateWib}</td>
                  <td className="px-3 py-2 font-semibold">{row.customerName}</td>
                  <td className="px-3 py-2">{row.padukuhan}</td>
                  <td className="px-3 py-2 text-right font-bold">{row.orderCount}</td>
                  <td className="px-3 py-2 text-right">
                    Rp{row.totalSpent.toLocaleString('id-ID')}
                  </td>
                </tr>
              ))}
              {report.customerDaily.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3 py-4 text-center text-[var(--vibe-text-sub)]">
                    Belum ada data pesanan.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
