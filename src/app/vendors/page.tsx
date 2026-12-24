import type { Metadata } from "next";
import { getVendors } from "@/db/queries";
import { Vendor } from "@/types";
import { urlFor } from "@/lib/img";
import Image from "next/image";
import Link from "next/link";
import { BadgeCheck, MapPin, Store } from "lucide-react";
import RatingBadge from "@/components/RatingBadge";
import {
  formatDisplayAddress,
  formatDisplayTitle,
  formatDescriptionText,
} from "@/lib/formatDisplay";

export const metadata: Metadata = {
  title: "Direktori Toko & UMKM",
  description:
    "Daftar lengkap lapak UMKM dan penyedia jasa warga Kalurahan Pondokrejo yang aktif melayani pesanan online.",
  alternates: { canonical: "/vendors" },
  openGraph: {
    type: "website",
    title: "Direktori Toko & UMKM | PAWON Pasar Warga Pondokrejo",
    description:
      "Temukan dan dukung lapak UMKM warga Kalurahan Pondokrejo.",
    url: "/vendors",
  },
  twitter: {
    card: "summary_large_image",
    title: "Direktori Toko & UMKM | PAWON Pasar Warga Pondokrejo",
    description:
      "Temukan dan dukung lapak UMKM warga Kalurahan Pondokrejo.",
  },
};

export default async function VendorsPage() {
  const vendors = (await getVendors()) as Vendor[];

  return (
    <div className="container mx-auto px-4 py-12">
      <div className="text-center mb-16">
        <h1 className="text-4xl md:text-6xl font-black text-slate-900 mb-4 tracking-tighter">
          UMKM <span className="text-red-600">Pondokrejo</span>.
        </h1>
        <p className="text-slate-500 font-medium max-w-2xl mx-auto">
          Dukung tetangga dengan berbelanja langsung dari pelaku usaha lokal terverifikasi di kalurahan kita.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
        {vendors.map((vendor) => {
          const displayVendorName = formatDisplayTitle(vendor.name);
          const displayAddress = formatDisplayAddress(vendor.address) || 'Pondokrejo';
          const cleanDescription = formatDescriptionText(vendor.description);
          return (
          <div 
            key={vendor._id}
            className="bg-white rounded-[3rem] p-8 border border-slate-100 shadow-xl shadow-slate-200/50 hover:shadow-2xl transition-all duration-500 group flex flex-col"
          >
            <div className="flex items-start justify-between mb-6">
              <div className="relative w-20 h-20 rounded-2xl overflow-hidden bg-white flex-shrink-0">
                {vendor.logo ? (
                  <Image
                    src={urlFor(vendor.logo).width(200).height(200).url()}
                    alt={displayVendorName}
                    fill
                    className="object-contain group-hover:scale-105 transition-transform duration-500"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-red-50 rounded-2xl">
                    <Store className="w-8 h-8 text-red-600" />
                  </div>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                {vendor.isOpen === false && (
                  <span className="bg-red-50 text-red-600 border border-red-200 text-[10px] font-black px-2.5 py-1 rounded-full">
                    Toko Tutup
                  </span>
                )}
                {vendor.isVerified && (
                  <div className="bg-blue-50 text-blue-600 p-2 rounded-xl" title="Terverifikasi">
                    <BadgeCheck className="w-5 h-5" />
                  </div>
                )}
              </div>
            </div>

            <div className="flex-grow">
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <h2 className="text-2xl font-black text-slate-900 group-hover:text-red-600 transition-colors">
                  {displayVendorName}
                </h2>
                <RatingBadge compact avg={vendor.ratingAvg} count={vendor.ratingCount} />
              </div>
              <div className="flex items-center gap-1.5 text-slate-500 text-sm font-semibold mb-4">
                <MapPin className="w-4 h-4 text-red-600 shrink-0" />
                <span className="line-clamp-1">{displayAddress}</span>
              </div>
              <p className="text-slate-500 text-sm leading-relaxed mb-8 line-clamp-3 font-medium">
                {cleanDescription || 'Pelaku UMKM kebanggaan kalurahan Pondokrejo yang menyediakan produk berkualitas.'}
              </p>
            </div>

            <Link 
              href={`/vendor/${vendor.slug}`}
              className="w-full bg-slate-900 text-white text-center font-black py-4 rounded-2xl group-hover:bg-red-600 transition-all shadow-xl shadow-slate-900/10 active:scale-95"
            >
              Lihat Lapak &rarr;
            </Link>
          </div>
          );
        })}
      </div>

      {vendors.length === 0 && (
        <div className="py-32 text-center bg-white rounded-[4rem] border-2 border-dashed border-slate-200">
          <p className="text-slate-400 font-bold text-xl text-center">Belum ada UMKM yang terdaftar.</p>
        </div>
      )}
    </div>
  );
}
