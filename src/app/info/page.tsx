import type { Metadata } from "next";
import Link from "next/link";
import { getArticles } from "@/db/queries";
import { getPublicPaymentSettings } from "@/lib/paymentSettings";
import { formatWhatsAppNumber } from "@/lib/formatDisplay";
import { Article } from "@/types";
import ArticleCard from "@/components/ArticleCard";
import { Info, MessageCircle, Search, Headphones } from "lucide-react";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Kabar Kalurahan",
  description:
    "Berita, pengumuman, dan informasi kegiatan ekonomi warga dari Kalurahan Pondokrejo, Tempel, Sleman.",
  alternates: { canonical: "/info" },
  openGraph: {
    type: "website",
    title: "Kabar Kalurahan | PAWON Pasar Warga Pondokrejo",
    description:
      "Informasi dan kabar terbaru seputar UMKM serta Kalurahan Pondokrejo.",
    url: "/info",
  },
  twitter: {
    card: "summary_large_image",
    title: "Kabar Kalurahan | PAWON Pasar Warga Pondokrejo",
    description:
      "Informasi dan kabar terbaru seputar UMKM serta Kalurahan Pondokrejo.",
  },
};

export default async function InfoPage() {
  const [articlesRaw, paymentSettings] = await Promise.all([
    getArticles(),
    getPublicPaymentSettings().catch(() => null),
  ]);
  const articles = articlesRaw as Article[];
  const csWaDigits = formatWhatsAppNumber(paymentSettings?.data?.supportAdminPhone);
  const csWaHref = csWaDigits
    ? `https://wa.me/${csWaDigits}?text=${encodeURIComponent(
        "Halo Admin CS PAWON Kalurahan Pondokrejo, saya ingin bertanya."
      )}`
    : null;

  return (
    <div className="container mx-auto px-4 py-12">
      <div className="text-center mb-10">
        <div className="inline-flex items-center gap-2 bg-blue-50 text-blue-600 px-4 py-2 rounded-2xl font-black text-xs uppercase tracking-widest mb-4">
          <Info className="w-4 h-4" />
          Kabar Kalurahan
        </div>
        <h1 className="text-4xl md:text-6xl font-black text-slate-900 mb-4 tracking-tighter">
          Info & <span className="text-red-600">Pengumuman</span>.
        </h1>
        <p className="text-slate-500 font-medium max-w-2xl mx-auto">
          Dapatkan informasi terbaru mengenai pelatihan UMKM, panduan penggunaan aplikasi PAWON, dan dukungan dari Pemerintah Kalurahan Pondokrejo.
        </p>
      </div>

      {csWaHref && (
        <section
          aria-label="Layanan WhatsApp Admin PAWON"
          className="relative overflow-hidden rounded-[var(--radius-lg)] bg-[var(--vibe-accent-2)] text-white p-6 sm:p-8 md:p-10 mb-14 border border-slate-800"
        >
          {/* Accent ribbon matching PAWON red identity */}
          <div
            aria-hidden="true"
            className="absolute inset-y-0 left-0 w-1.5 sm:w-2 bg-[var(--vibe-accent-1)]"
          />
          <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6 pl-2 sm:pl-3">
            <div className="max-w-xl">
              <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-[11px] font-black uppercase tracking-widest text-red-200 mb-3">
                <Headphones className="w-3.5 h-3.5 shrink-0" />
                <span>Layanan Warga</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-white leading-tight">
                Butuh bantuan soal PAWON?
              </h2>
              <p className="mt-2.5 text-sm sm:text-base font-medium text-slate-300 leading-relaxed">
                Tanya pesanan, pendaftaran lapak, kurir, atau info kegiatan Kalurahan Pondokrejo langsung lewat WhatsApp Admin.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row md:flex-col lg:flex-row items-stretch sm:items-center gap-3 shrink-0">
              <a
                href={csWaHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--vibe-success)] px-6 py-3.5 text-sm font-black text-white hover:bg-green-700 transition-colors active:scale-95 min-h-[44px]"
              >
                <MessageCircle className="w-5 h-5 shrink-0" />
                <span>Chat Admin via WhatsApp</span>
              </a>
              <Link
                href="/track"
                className="inline-flex items-center justify-center gap-2 rounded-[var(--radius-md)] bg-white/10 px-5 py-3.5 text-sm font-bold text-white hover:bg-white/20 transition-colors active:scale-95 min-h-[44px]"
              >
                <Search className="w-4 h-4 shrink-0" />
                <span>Lacak Pesanan</span>
              </Link>
            </div>
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-16 -top-16 h-52 w-52 rounded-full bg-[var(--vibe-accent-1)]/20"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute right-20 -bottom-20 h-40 w-40 rounded-full bg-white/5"
          />
        </section>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
        {articles.map((article) => (
          <ArticleCard key={article._id} article={article} />
        ))}
      </div>

      {articles.length === 0 && (
        <div className="py-32 text-center bg-white rounded-[4rem] border-2 border-dashed border-slate-200">
          <p className="text-slate-400 font-bold text-xl">Belum ada pengumuman terbaru saat ini.</p>
        </div>
      )}
    </div>
  );
}
