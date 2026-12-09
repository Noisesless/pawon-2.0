import React from 'react'
import {
  FinanceCashReport,
  FinanceReportPaperSize,
  FinanceReportRow,
} from '@/lib/financeReport'

interface AdminFinancePrintReportProps {
  report: FinanceCashReport
  paperSize: FinanceReportPaperSize
  isPrintDom?: boolean
}

function formatRp(n: number): string {
  return `Rp${Math.round(n || 0).toLocaleString('id-ID')}`
}

function SummaryTable({
  title,
  firstColumnHeader,
  rows,
  totals,
  emptyLabel,
}: {
  title: string
  firstColumnHeader: string
  rows: FinanceReportRow[]
  totals: FinanceReportRow
  emptyLabel: string
}) {
  return (
    <section className="mb-5">
      <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-900 mb-1.5">
        {title}
      </h2>
      <table className="w-full border-collapse border border-slate-700 text-[10px] tabular-nums">
        <thead>
          <tr className="bg-slate-100 text-slate-900">
            <th className="border border-slate-700 px-2 py-1.5 text-center w-8">No</th>
            <th className="border border-slate-700 px-2 py-1.5 text-left">{firstColumnHeader}</th>
            <th className="border border-slate-700 px-2 py-1.5 text-center w-12">Order</th>
            <th className="border border-slate-700 px-2 py-1.5 text-right">Produk/Penjual</th>
            <th className="border border-slate-700 px-2 py-1.5 text-right">Tunai (COD)</th>
            <th className="border border-slate-700 px-2 py-1.5 text-right">Non-Tunai (QRIS)</th>
            <th className="border border-slate-700 px-2 py-1.5 text-right">Upah Kurir</th>
            <th className="border border-slate-700 px-2 py-1.5 text-right">Kas Kalurahan</th>
            <th className="border border-slate-700 px-2 py-1.5 text-right">Total Bruto</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td
                colSpan={9}
                className="border border-slate-700 px-3 py-4 text-center text-slate-500"
              >
                {emptyLabel}
              </td>
            </tr>
          ) : (
            rows.map((row, idx) => (
              <tr key={row.key} className="even:bg-slate-50/60">
                <td className="border border-slate-700 px-2 py-1 text-center">{idx + 1}</td>
                <td className="border border-slate-700 px-2 py-1 font-semibold">{row.label}</td>
                <td className="border border-slate-700 px-2 py-1 text-center">
                  {row.orderCount}
                </td>
                <td className="border border-slate-700 px-2 py-1 text-right">
                  {formatRp(row.productSubtotal)}
                </td>
                <td className="border border-slate-700 px-2 py-1 text-right">
                  {formatRp(row.codTotal)}
                </td>
                <td className="border border-slate-700 px-2 py-1 text-right">
                  {formatRp(row.qrisTotal)}
                </td>
                <td className="border border-slate-700 px-2 py-1 text-right">
                  {formatRp(row.courierCommissionTotal)}
                </td>
                <td className="border border-slate-700 px-2 py-1 text-right font-semibold">
                  {formatRp(row.kalurahanFeeTotal)}
                </td>
                <td className="border border-slate-700 px-2 py-1 text-right font-bold">
                  {formatRp(row.grandTotal)}
                </td>
              </tr>
            ))
          )}
        </tbody>
        <tfoot>
          <tr className="bg-slate-100 font-bold text-slate-900">
            <td colSpan={2} className="border border-slate-700 px-2 py-1.5 text-right uppercase">
              Jumlah Total
            </td>
            <td className="border border-slate-700 px-2 py-1.5 text-center">
              {totals.orderCount}
            </td>
            <td className="border border-slate-700 px-2 py-1.5 text-right">
              {formatRp(totals.productSubtotal)}
            </td>
            <td className="border border-slate-700 px-2 py-1.5 text-right">
              {formatRp(totals.codTotal)}
            </td>
            <td className="border border-slate-700 px-2 py-1.5 text-right">
              {formatRp(totals.qrisTotal)}
            </td>
            <td className="border border-slate-700 px-2 py-1.5 text-right">
              {formatRp(totals.courierCommissionTotal)}
            </td>
            <td className="border border-slate-700 px-2 py-1.5 text-right">
              {formatRp(totals.kalurahanFeeTotal)}
            </td>
            <td className="border border-slate-700 px-2 py-1.5 text-right">
              {formatRp(totals.grandTotal)}
            </td>
          </tr>
        </tfoot>
      </table>
    </section>
  )
}

export default function AdminFinancePrintReport({
  report,
  paperSize,
  isPrintDom = false,
}: AdminFinancePrintReportProps) {
  const pageRule =
    paperSize === 'A4-landscape'
      ? '@page { size: A4 landscape; margin: 10mm 12mm; }'
      : paperSize === 'F4'
        ? '@page { size: 215mm 330mm portrait; margin: 12mm 14mm; }'
        : '@page { size: A4 portrait; margin: 12mm 14mm; }'

  const previewPaperWidthClass =
    paperSize === 'A4-landscape' ? 'max-w-[297mm]' : 'max-w-[210mm]'

  return (
    <div
      className={`bg-white text-slate-900 font-sans leading-snug ${
        isPrintDom
          ? 'w-full p-0'
          : `w-full ${previewPaperWidthClass} mx-auto p-6 sm:p-10 border border-slate-300 shadow-lg`
      }`}
    >
      {isPrintDom && <style media="print">{pageRule}</style>}

      {/* Kop Laporan Resmi */}
      <header className="border-b-2 border-slate-900 pb-3 mb-4 text-center">
        <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-slate-600">
          Pemerintah Kalurahan Pondokrejo • Kapanewon Tempel • Kabupaten Sleman
        </p>
        <h1 className="text-lg font-black uppercase tracking-wide mt-0.5 text-slate-900">
          Laporan Rekapitulasi Kas PAWON
        </h1>
        <p className="text-xs font-bold text-slate-800 mt-0.5">{report.periodTitle}</p>
      </header>

      {/* Baris Metadata */}
      <div className="flex flex-wrap justify-between gap-2 text-[10px] text-slate-700 mb-4">
        <div>
          <span className="font-semibold">Total Transaksi Selesai:</span>{' '}
          <span className="font-bold">
            {report.totals.orderCount} order ({report.totals.codCount} COD /{' '}
            {report.totals.qrisCount} QRIS)
          </span>
        </div>
        <div>
          <span className="font-semibold">Dicetak:</span>{' '}
          <span className="font-bold">{report.generatedAtLabel}</span>
        </div>
      </div>

      {/* Ringkasan Eksekutif 4 Kolom */}
      <table className="w-full border-collapse border border-slate-700 text-[10px] tabular-nums mb-5">
        <tbody>
          <tr className="bg-slate-50">
            <td className="border border-slate-700 px-2.5 py-2 w-1/4">
              <div className="text-[9px] font-bold uppercase text-slate-600">
                Omzet Produk / Penjual
              </div>
              <div className="text-sm font-black text-slate-900 mt-0.5">
                {formatRp(report.totals.productSubtotal)}
              </div>
            </td>
            <td className="border border-slate-700 px-2.5 py-2 w-1/4">
              <div className="text-[9px] font-bold uppercase text-slate-600">
                Tunai COD / QRIS Masuk
              </div>
              <div className="text-xs font-black text-slate-900 mt-0.5">
                {formatRp(report.totals.codTotal)} / {formatRp(report.totals.qrisTotal)}
              </div>
            </td>
            <td className="border border-slate-700 px-2.5 py-2 w-1/4">
              <div className="text-[9px] font-bold uppercase text-slate-600">
                Total Upah Kurir
              </div>
              <div className="text-sm font-black text-slate-900 mt-0.5">
                {formatRp(report.totals.courierCommissionTotal)}
              </div>
            </td>
            <td className="border border-slate-700 px-2.5 py-2 w-1/4 bg-slate-100">
              <div className="text-[9px] font-bold uppercase text-slate-700">
                Pendapatan Kas Kalurahan
              </div>
              <div className="text-sm font-black text-slate-900 mt-0.5">
                {formatRp(report.totals.kalurahanFeeTotal)}
              </div>
            </td>
          </tr>
        </tbody>
      </table>

      {/* Tabel Utama Berdasarkan Jenis Periode */}
      {report.periodType === 'daily' ? (
        <>
          <SummaryTable
            title="A. Rekapitulasi Kas per Kurir"
            firstColumnHeader="Nama Kurir"
            rows={report.summaryRows}
            totals={report.totals}
            emptyLabel="Tidak ada transaksi selesai pada tanggal ini."
          />

          <section className="mb-6">
            <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-900 mb-1.5">
              B. Rincian Transaksi Selesai ({report.detailRows.length} Order)
            </h2>
            <table className="w-full border-collapse border border-slate-700 text-[9.5px] tabular-nums">
              <thead>
                <tr className="bg-slate-100 text-slate-900">
                  <th className="border border-slate-700 px-1.5 py-1 text-center w-7">No</th>
                  <th className="border border-slate-700 px-1.5 py-1 text-left">Kode Order</th>
                  <th className="border border-slate-700 px-1.5 py-1 text-center">Jam</th>
                  <th className="border border-slate-700 px-1.5 py-1 text-left">Penjual</th>
                  <th className="border border-slate-700 px-1.5 py-1 text-left">Pembeli</th>
                  <th className="border border-slate-700 px-1.5 py-1 text-left">Kurir</th>
                  <th className="border border-slate-700 px-1.5 py-1 text-center">Bayar</th>
                  <th className="border border-slate-700 px-1.5 py-1 text-right">Barang</th>
                  <th className="border border-slate-700 px-1.5 py-1 text-right">Upah</th>
                  <th className="border border-slate-700 px-1.5 py-1 text-right">Kas Desa</th>
                  <th className="border border-slate-700 px-1.5 py-1 text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {report.detailRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={11}
                      className="border border-slate-700 px-3 py-4 text-center text-slate-500"
                    >
                      Tidak ada rincian transaksi pada tanggal ini.
                    </td>
                  </tr>
                ) : (
                  report.detailRows.map((d, idx) => (
                    <tr key={d.orderNumber} className="even:bg-slate-50/60">
                      <td className="border border-slate-700 px-1.5 py-1 text-center">
                        {idx + 1}
                      </td>
                      <td className="border border-slate-700 px-1.5 py-1 font-mono font-semibold">
                        {d.orderNumber}
                      </td>
                      <td className="border border-slate-700 px-1.5 py-1 text-center whitespace-nowrap">
                        {d.timeWib.replace(' WIB', '')}
                      </td>
                      <td className="border border-slate-700 px-1.5 py-1">{d.vendorSummary}</td>
                      <td className="border border-slate-700 px-1.5 py-1">{d.customerName}</td>
                      <td className="border border-slate-700 px-1.5 py-1">{d.courierName}</td>
                      <td className="border border-slate-700 px-1.5 py-1 text-center uppercase font-semibold">
                        {d.paymentMethod}
                      </td>
                      <td className="border border-slate-700 px-1.5 py-1 text-right">
                        {formatRp(d.productSubtotal)}
                      </td>
                      <td className="border border-slate-700 px-1.5 py-1 text-right">
                        {formatRp(d.courierCommissionAmount)}
                      </td>
                      <td className="border border-slate-700 px-1.5 py-1 text-right">
                        {formatRp(d.kalurahanFeeAmount)}
                      </td>
                      <td className="border border-slate-700 px-1.5 py-1 text-right font-bold">
                        {formatRp(d.totalAmount)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </section>
        </>
      ) : (
        <>
          <SummaryTable
            title={
              report.periodType === 'monthly'
                ? 'A. Rekapitulasi Harian dalam Bulan Berjalan'
                : 'A. Rekapitulasi Bulanan dalam Tahun Berjalan'
            }
            firstColumnHeader={report.periodType === 'monthly' ? 'Tanggal' : 'Bulan'}
            rows={report.summaryRows}
            totals={report.totals}
            emptyLabel="Tidak ada transaksi selesai pada periode ini."
          />

          <SummaryTable
            title="B. Rekapitulasi Kinerja & Kas per Kurir"
            firstColumnHeader="Nama Kurir"
            rows={report.courierRows}
            totals={report.totals}
            emptyLabel="Belum ada transaksi kurir pada periode ini."
          />
        </>
      )}

      {/* Blok Pengesahan */}
      <footer className="mt-8 pt-2 grid grid-cols-2 gap-8 text-[10.5px] text-slate-800 break-inside-avoid">
        <div className="text-center">
          <p>Mengetahui,</p>
          <p className="font-bold">Pengelola PAWON Kalurahan Pondokrejo</p>
          <div className="h-14" />
          <p className="font-semibold">( .................................................. )</p>
        </div>
        <div className="text-center">
          <p>Pondokrejo, {report.generatedAtLabel.split(',')[0]}</p>
          <p className="font-bold">Admin / Bendahara Keuangan</p>
          <div className="h-14" />
          <p className="font-semibold">( .................................................. )</p>
        </div>
      </footer>
    </div>
  )
}
