import { sanityFetch } from "@/sanity/lib/live";
import { VENDOR_BY_SLUG_QUERY, PRODUCTS_BY_VENDOR_QUERY, SERVICES_BY_VENDOR_QUERY } from "@/sanity/lib/queries";
import { Vendor, Product, Service } from "@/types";
import { urlFor } from "@/sanity/lib/image";
import Image from "next/image";
import Link from "next/link";
import ProductCard from "@/components/ProductCard";
import ServiceCard from "@/components/ServiceCard";
import RatingBadge from "@/components/RatingBadge";
import VendorReviewsSection from "@/components/VendorReviewsSection";
import { getVendorPublicReviews } from "@/app/actions/reviews";
import { notFound } from "next/navigation";
import { BadgeCheck, MapPin, MessageCircle, Store, ChevronLeft, Package, Briefcase, Check } from "lucide-react";
import {
  formatDisplayAddress,
  formatDisplayTitle,
  formatDescriptionText,
  formatWhatsAppNumber,
  parseStructuredDescription,
} from "@/lib/formatDisplay";

interface Props {
  params: Promise<{ slug: string }>;
}

export default async function MobileVendorShopPage({ params }: Props) {
  const { slug } = await params;

  const [{ data: vendor }, { data: products }, { data: services }] = await Promise.all([
    sanityFetch({ query: VENDOR_BY_SLUG_QUERY, params: { slug } }) as Promise<{ data: Vendor | null }>,
    sanityFetch({ query: PRODUCTS_BY_VENDOR_QUERY, params: { slug } }) as Promise<{ data: Product[] }>,
    sanityFetch({ query: SERVICES_BY_VENDOR_QUERY, params: { slug } }) as Promise<{ data: Service[] }>
  ]);

  if (!vendor) {
    notFound();
  }

  const reviewsRes = await getVendorPublicReviews(vendor._id);
  const vendorReviews = reviewsRes.data || [];

  const displayVendorName = formatDisplayTitle(vendor.name);
  const displayAddress = formatDisplayAddress(vendor.address) || "Pondokrejo";
  const parsedDesc = parseStructuredDescription(vendor.description);
  const cleanDescription = formatDescriptionText(vendor.description);
  const waPhone = formatWhatsAppNumber(vendor.phone);

  return (
    <div className="flex flex-col min-h-screen bg-gray-50 pb-20">
      <header className="sticky top-0 bg-white/80 backdrop-blur-md z-40 border-b border-slate-100 p-4 flex items-center gap-4">
        <Link href="/vendors" className="p-2 rounded-xl bg-slate-50 text-slate-900 active:scale-90 transition-all">
          <ChevronLeft className="w-6 h-6" />
        </Link>
        <h1 className="text-lg font-black text-slate-900 truncate">{displayVendorName}</h1>
      </header>

      <main>
        {/* Vendor Header */}
        <div className="bg-white p-6 pb-8 rounded-b-[2.5rem] shadow-sm mb-6">
          <div className="flex items-start gap-4 mb-5">
            <div className="relative w-20 h-20 rounded-2xl overflow-hidden bg-white flex-shrink-0">
              {vendor.logo ? (
                <Image
                  src={urlFor(vendor.logo).width(200).height(200).url()}
                  alt={displayVendorName}
                  fill
                  className="object-contain"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center bg-green-50 rounded-2xl">
                  <Store className="w-9 h-9 text-green-600" />
                </div>
              )}
            </div>
            <div className="flex-grow min-w-0">
              <h2 className="text-xl font-black text-slate-900 tracking-tight leading-snug mb-1.5">
                {displayVendorName}
              </h2>
              <div className="flex flex-wrap items-center gap-1.5 mb-2">
                {vendor.isVerified && (
                  <span className="inline-flex items-center gap-1 bg-blue-50 text-blue-600 px-2.5 py-0.5 rounded-full font-black text-[10px]">
                    <BadgeCheck className="w-3.5 h-3.5" />
                    Terverifikasi
                  </span>
                )}
                <RatingBadge compact avg={vendor.ratingAvg} count={vendor.ratingCount} />
                {vendor.isOpen === false && (
                  <span className="inline-flex items-center bg-red-50 text-red-600 border border-red-200 px-2.5 py-0.5 rounded-full font-black text-[10px]">
                    Toko Tutup
                  </span>
                )}
              </div>
              <div className="flex items-start gap-1 text-slate-500 font-semibold text-xs">
                <MapPin className="w-3.5 h-3.5 text-green-600 shrink-0 mt-0.5" />
                <span>{displayAddress}</span>
              </div>
            </div>
          </div>

          {parsedDesc.bullets.length > 0 && parsedDesc.paragraphs.length === 0 ? (
            <div className="flex flex-wrap gap-1.5 mb-6">
              {parsedDesc.bullets.map((item, idx) => (
                <span
                  key={idx}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-50 border border-slate-200/80 text-slate-700 text-xs font-semibold"
                >
                  <Check className="w-3.5 h-3.5 text-green-600 shrink-0" />
                  <span>{item}</span>
                </span>
              ))}
            </div>
          ) : (
            <p className="text-slate-600 text-sm leading-relaxed font-medium mb-6 whitespace-pre-line">
              {cleanDescription || 'Selamat datang di lapak resmi kami di Pasar PAWON.'}
            </p>
          )}

          {waPhone && (
            <a
              href={`https://wa.me/${waPhone}`}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full flex items-center justify-center gap-2.5 bg-green-600 text-white font-black py-3.5 rounded-2xl shadow-lg shadow-green-600/20 active:scale-95 transition-all"
            >
              <MessageCircle className="w-5 h-5" />
              <span>Tanya Penjual via WhatsApp</span>
            </a>
          )}
        </div>

        {/* Catalog Sections */}
        <div className="p-6 space-y-12">
          {/* Products */}
          {products.length > 0 && (
            <section>
              <div className="flex items-center gap-2 mb-6">
                <div className="bg-green-100 p-1.5 rounded-lg">
                  <Package className="w-4 h-4 text-green-700" />
                </div>
                <h3 className="text-xl font-black text-slate-900 tracking-tight">Katalog Produk</h3>
              </div>
              <div className="grid grid-cols-2 gap-4">
                {products.map((product) => (
                  <ProductCard key={product._id} product={product} />
                ))}
              </div>
            </section>
          )}

          {/* Services */}
          {services.length > 0 && (
            <section>
              <div className="flex items-center gap-2 mb-6">
                <div className="bg-blue-100 p-1.5 rounded-lg">
                  <Briefcase className="w-4 h-4 text-blue-700" />
                </div>
                <h3 className="text-xl font-black text-slate-900 tracking-tight">Layanan Jasa</h3>
              </div>
              <div className="grid grid-cols-1 gap-4">
                {services.map((service) => (
                  <ServiceCard key={service._id} service={service} />
                ))}
              </div>
            </section>
          )}

          {products.length === 0 && services.length === 0 && (
            <div className="py-20 text-center">
              <p className="text-slate-400 font-bold">Toko ini belum mengunggah produk atau jasa.</p>
            </div>
          )}

          <VendorReviewsSection
            reviews={vendorReviews}
            ratingAvg={vendor.ratingAvg}
            ratingCount={vendor.ratingCount}
          />
        </div>
      </main>
    </div>
  );
}
