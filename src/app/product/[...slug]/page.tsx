import type { Metadata } from "next";
import { getProductBySlug, getProducts, getOrderProductFrequency } from "@/db/queries";
import { urlFor } from "@/lib/img";
import { computeRelatedBestSellers } from "@/lib/bestSellers";
import RelatedProductsMarquee from "@/components/RelatedProductsMarquee";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MessageCircle, MapPin, ChevronLeft } from "lucide-react";
import AddToCartButton from "@/components/Cart/AddToCartButton";
import { normalizeSlugSegments } from "@/lib/slug";
import { Product } from "@/types";
import {
  formatDescriptionText,
  formatDisplayAddress,
  formatDisplayTitle,
  formatWhatsAppNumber,
} from "@/lib/formatDisplay";

interface Props {
  params: Promise<{ slug: string[] }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug: slugSegments } = await params;
  const slug = normalizeSlugSegments(slugSegments);
  const product = (await getProductBySlug(slug)) as Product | null;

  if (!product) {
    return { title: "Produk Tidak Ditemukan" };
  }

  const ogImage = product.image
    ? urlFor(product.image).width(1200).height(630).url()
    : "/logo-pawon.webp";
  const priceText = `Rp${Number(product.price || 0).toLocaleString("id-ID")}`;
  const vendorName = product.vendor?.name || "UMKM Pondokrejo";
  const description =
    product.description?.slice(0, 155) ||
    `Beli ${product.name} (${priceText}) dari ${vendorName} di PAWON — Pasar Warga Pondokrejo.`;

  return {
    title: product.name,
    description,
    alternates: { canonical: `/product/${slug}` },
    openGraph: {
      type: "website",
      title: `${product.name} — ${priceText}`,
      description,
      url: `/product/${slug}`,
      images: [{ url: ogImage, width: 1200, height: 630, alt: product.name }],
    },
    twitter: {
      card: "summary_large_image",
      title: `${product.name} — ${priceText}`,
      description,
      images: [ogImage],
    },
  };
}

export default async function ProductPage({ params }: Props) {
  const { slug: slugSegments } = await params;
  const slug = normalizeSlugSegments(slugSegments);
  const [rawProduct, allProducts, freqRows] = await Promise.all([
    getProductBySlug(slug),
    getProducts(),
    getOrderProductFrequency(),
  ]);
  const product = rawProduct as Product | null;

  if (!product) {
    notFound();
  }

  const relatedProducts = computeRelatedBestSellers(product, allProducts, freqRows, 8);

  const displayProductName = formatDisplayTitle(product.name);
  const displayVendorName = formatDisplayTitle(product.vendor?.name || "UMKM Pondokrejo");
  const cleanDescription = formatDescriptionText(product.description);
  const displayAddress = formatDisplayAddress(product.vendor?.address) || "Pondokrejo";
  const waPhone = formatWhatsAppNumber(product.vendor?.phone);

  const siteUrl = process.env.NEXT_PUBLIC_BASE_URL || "https://pawon.pondokrejo.id";
  const productJsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: displayProductName,
    description:
      cleanDescription ||
      `${displayProductName} dari ${displayVendorName}`,
    image: product.image ? urlFor(product.image).width(800).url() : `${siteUrl}/logo-pawon.webp`,
    offers: {
      "@type": "Offer",
      priceCurrency: "IDR",
      price: product.price,
      availability:
        (product.stock ?? 1) > 0
          ? "https://schema.org/InStock"
          : "https://schema.org/OutOfStock",
      seller: product.vendor?.name
        ? { "@type": "Organization", name: displayVendorName }
        : undefined,
    },
  };

  return (
    <div className="container mx-auto px-4 py-12">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(productJsonLd).replace(/</g, '\\u003c'),
        }}
      />
      <Link href="/" className="inline-flex items-center gap-2 text-slate-400 font-bold mb-8 hover:text-red-700 transition-colors group">
        <div className="p-2 rounded-lg bg-white border border-slate-100 group-hover:border-red-100 group-hover:bg-red-50 transition-all">
          <ChevronLeft className="w-4 h-4" />
        </div>
        Kembali ke Pasar
      </Link>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-16 items-start">
        {/* Left: Image */}
        <div className="lg:col-span-7 sticky top-32">
          <div className="relative aspect-square rounded-[3rem] overflow-hidden bg-white shadow-2xl shadow-slate-200 border border-slate-100">
            {product.image && (
              <Image
                src={urlFor(product.image).width(1200).height(1200).url()}
                alt={product.name}
                fill
                className="object-cover"
                priority
              />
            )}
          </div>
        </div>

        {/* Right: Info */}
        <div className="lg:col-span-5 flex flex-col pt-4">
          <div className="mb-10">
            <div className="flex flex-wrap items-center gap-2.5 mb-5">
              <span className="bg-red-100 text-red-700 px-3.5 py-1 rounded-full text-xs font-bold">
                {displayVendorName}
              </span>
              <span className={`text-xs font-bold px-3 py-1 rounded-full border ${product.stock > 0 ? "border-red-200 text-red-600 bg-red-50" : "border-red-200 text-red-600 bg-red-50"}`}>
                {product.stock > 0 ? "Stok Ready" : "Stok Habis"}
              </span>
            </div>
            <h1 className="text-3xl md:text-5xl font-black text-slate-900 leading-tight tracking-tight mb-4">
              {displayProductName}
            </h1>
            <p className="text-3xl md:text-4xl font-black text-red-700">
              Rp{product.price.toLocaleString("id-ID")}
            </p>
          </div>

          <div className="prose prose-slate max-w-none mb-12">
            <h4 className="text-xs font-black uppercase tracking-widest text-slate-400 mb-3">Deskripsi Produk</h4>
            <p className="text-base md:text-lg text-slate-600 leading-relaxed font-medium whitespace-pre-line">
              {cleanDescription || "Produk UMKM berkualitas tinggi dari warga Pondokrejo."}
            </p>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-col sm:flex-row gap-4 mb-16">
            <div className="flex-grow">
              <AddToCartButton product={product} />
            </div>
            {waPhone && (
              <a
                href={`https://wa.me/${waPhone}?text=${encodeURIComponent(`Halo, saya tertarik dengan produk ${displayProductName} di Pasar Pondokrejo.`)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-3 bg-white border-2 border-slate-200 text-slate-900 font-black py-4 px-8 rounded-3xl hover:bg-slate-50 transition-all active:scale-95 shadow-lg shadow-slate-100"
              >
                <MessageCircle className="w-6 h-6 text-green-600" />
                <span>Tanya Penjual</span>
              </a>
            )}
          </div>

          {/* Vendor Card */}
          <div className="bg-slate-900 rounded-[2.5rem] p-8 text-white relative overflow-hidden group">
            <div className="relative z-10">
              <div className="flex items-center gap-4 mb-6">
                <div className="bg-white/20 p-3 rounded-2xl backdrop-blur-md">
                  <MapPin className="w-6 h-6 text-red-400" />
                </div>
                <div>
                  <h4 className="text-xl font-black">{displayVendorName}</h4>
                  <p className="text-slate-400 text-sm font-medium">{displayAddress}</p>
                </div>
              </div>
              <Link href={`/vendor/${product.vendor.slug || ''}`} className="inline-flex text-sm font-bold text-red-400 hover:text-red-300 transition-colors">
                Lihat Semua Produk Toko Ini &rarr;
              </Link>
            </div>
            {/* Decor */}
            <div className="absolute top-0 right-0 w-32 h-32 bg-red-500/10 blur-2xl rounded-full -mr-16 -mt-16 group-hover:bg-red-500/20 transition-colors"></div>
          </div>
        </div>
      </div>

      <RelatedProductsMarquee products={relatedProducts} />
    </div>
  );
}
