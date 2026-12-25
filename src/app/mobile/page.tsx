import { getProducts, getBanners, getOrderProductFrequency, getPromoProducts, getCategories, getServices, getLatestArticles } from "@/db/queries";
import { computeDynamicBestSellers } from "@/lib/bestSellers";
import { getActiveStorefrontCategories, getCategoryStorefrontHref } from "@/lib/categories";
import { urlFor } from "@/lib/img";
import ProductCard from "@/components/ProductCard";
import ServiceCard from "@/components/ServiceCard";
import ArticleCard from "@/components/ArticleCard";
import SearchFilter from "@/components/SearchFilter";
import PromoBanner from "@/components/PromoBanner";
import InstallGuideDialog from "@/components/InstallGuideDialog";
import { Product, Banner, Category, Service, Article } from "@/types";
import { Suspense } from "react";
import Link from "next/link";
import Image from "next/image";
import { getPublicPaymentSettings } from "@/lib/paymentSettings";
import { formatWhatsAppNumber } from "@/lib/formatDisplay";
import { BadgeCheck, Store, Truck, Search, Rocket, LayoutGrid, Tag, Flame, Wrench, ShieldCheck, Newspaper, MessageCircle } from "lucide-react";

interface Props {
  searchParams: Promise<{ q?: string }>;
}

export const dynamic = "force-dynamic";

export default async function MobileHome({ searchParams }: Props) {
  const { q: search } = await searchParams;

  const [products, banners, orderFreqRows, promoProducts, categories, services, articles, paymentSettings] = await Promise.all([
    getProducts({ search: search || null }),
    getBanners(),
    getOrderProductFrequency(),
    getPromoProducts(),
    getCategories(),
    getServices(),
    getLatestArticles(),
    getPublicPaymentSettings().catch(() => null),
  ]);
  const csWaDigits = formatWhatsAppNumber(paymentSettings?.data?.supportAdminPhone);
  const csWaHref = csWaDigits
    ? `https://wa.me/${csWaDigits}?text=${encodeURIComponent("Halo Admin PAWON Pondokrejo, saya ingin bertanya.")}`
    : null;

  const bestSellers = computeDynamicBestSellers(products, orderFreqRows, 8);
  const activeCategories = getActiveStorefrontCategories(categories || []);
  const displayCategories = activeCategories.length > 0 ? activeCategories : categories;

  const isSearching = !!search;

  return (
    <div className="flex flex-col min-h-[100dvh]">
      {/* Mobile Hero - Hide when searching */}
      {!isSearching && (
        <section className="relative h-[50vh] flex items-end p-6 overflow-hidden">
          <Image 
            src="/hero.webp" 
            alt="Hero" 
            fill 
            sizes="100vw"
            fetchPriority="high"
            className="object-cover z-0"
            priority
          />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-900 via-slate-900/40 to-transparent z-10" />
          
          <div className="relative z-20 w-full">
            <div className="inline-flex items-center gap-2 bg-white/10 text-white px-3 py-1.5 rounded-full text-[10px] font-black uppercase tracking-widest mb-4 border border-white/20 backdrop-blur-md">
              <img src="/icon-192.png" alt="Logo PAWON" className="w-4 h-4 object-contain rounded-sm" />
              Produk Lokal Pondokrejo
            </div>
            <h1 className="text-4xl font-black text-white leading-tight tracking-tight mb-4">
              PAWON - <span className="text-red-500">Pasar Online</span> Warga Pondokrejo
            </h1>
          </div>
        </section>
      )}

      <div className={`p-6 space-y-12 ${isSearching ? 'pt-8' : ''}`}>
        {/* Search */}
        <div className={isSearching ? "sticky top-4 z-40" : ""}>
          <Suspense fallback={<div className="h-14 bg-slate-200 rounded-[2rem] animate-pulse" />}>
            <SearchFilter />
          </Suspense>
        </div>

        {!isSearching && (
          <div className="grid grid-cols-3 gap-2.5">
            <Link
              href="/lapak"
              className="bg-white border border-slate-100 rounded-2xl p-3 flex flex-col items-center text-center gap-1.5 active:scale-95 transition-transform"
            >
              <span className="w-9 h-9 rounded-xl bg-red-50 text-red-700 flex items-center justify-center">
                <Store className="w-4 h-4" />
              </span>
              <span className="text-[11px] font-black text-slate-900 leading-tight">Login Penjual</span>
            </Link>
            <Link
              href="/kurir"
              className="bg-white border border-slate-100 rounded-2xl p-3 flex flex-col items-center text-center gap-1.5 active:scale-95 transition-transform"
            >
              <span className="w-9 h-9 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center">
                <Truck className="w-4 h-4" />
              </span>
              <span className="text-[11px] font-black text-slate-900 leading-tight">Login Kurir</span>
            </Link>
            <Link
              href="/track"
              className="bg-white border border-slate-100 rounded-2xl p-3 flex flex-col items-center text-center gap-1.5 active:scale-95 transition-transform"
            >
              <span className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center">
                <Search className="w-4 h-4" />
              </span>
              <span className="text-[11px] font-black text-slate-900 leading-tight">Lacak Order</span>
            </Link>
          </div>
        )}

        {isSearching ? (
          <section className="animate-in fade-in slide-in-from-top-4 duration-500">
            <div className="flex items-center justify-between mb-8">
              <div>
                <p className="text-[10px] font-black uppercase tracking-[0.2em] text-red-600 mb-1">Hasil Pencarian</p>
                <h2 className="text-2xl font-black text-slate-900 tracking-tight italic">"{search}"</h2>
              </div>
              <Link href="/" className="text-xs font-black text-slate-400 uppercase tracking-widest bg-slate-100 px-4 py-2 rounded-xl">
                Reset
              </Link>
            </div>

            <div className="grid grid-cols-2 gap-4">
              {products.map((product: Product) => (
                <ProductCard key={product._id} product={product} />
              ))}
            </div>

            {products.length === 0 && (
              <div className="py-24 text-center bg-white rounded-[3rem] border-2 border-dashed border-slate-100">
                <div className="bg-slate-50 w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4">
                  <BadgeCheck className="w-8 h-8 text-slate-200" />
                </div>
                <p className="text-slate-400 font-black uppercase tracking-widest text-xs">Produk Tidak Ditemukan</p>
                <p className="text-slate-300 text-[10px] mt-1 px-10">Coba gunakan kata kunci lain seperti "beras" atau "telur".</p>
              </div>
            )}
          </section>
        ) : (
          <>
            {/* Categories - Horizontal Scroll */}
            {displayCategories.length > 0 && (
              <section>
                <div className="flex items-center justify-between mb-6">
                  <h2 className="text-xl font-black text-slate-900 tracking-tight inline-flex items-center gap-2"><LayoutGrid className="w-5 h-5 text-red-600 shrink-0" /><span>Kategori</span></h2>
                  <Link href="/categories" className="text-xs font-black text-red-700 uppercase tracking-widest">
                    Semua &rarr;
                  </Link>
                </div>
                <div className="flex gap-4 overflow-x-auto no-scrollbar snap-x snap-mandatory">
                  {displayCategories.map((category) => (
                    <Link 
                      key={category._id}
                      prefetch={false}
                      href={getCategoryStorefrontHref(category, true)}
                      className="min-w-[140px] w-[140px] group relative h-48 rounded-[2rem] overflow-hidden shadow-lg snap-start active:scale-95 transition-all"
                    >
                      {category.image ? (
                        <Image
                          src={urlFor(category.image).width(300).height(450).url()}
                          alt={category.name}
                          fill
                          sizes="140px"
                          className="object-cover"
                        />
                      ) : (
                        <div className="w-full h-full bg-gradient-to-br from-emerald-700 to-slate-900" />
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-slate-900/60 via-transparent to-transparent" />
                      <div className="absolute bottom-4 left-3 right-4 text-white text-center">
                        <h3 className="font-black text-xs leading-tight">{category.name}</h3>
                      </div>
                    </Link>
                  ))}
                </div>
              </section>
            )}

            {/* Promo Products - Horizontal Scroll */}
            {promoProducts.length > 0 && (
              <section>
                <div className="flex items-center justify-between mb-6">
                  <h2 className="text-xl font-black text-slate-900 tracking-tight inline-flex items-center gap-2"><Tag className="w-5 h-5 text-red-500 shrink-0" /><span>Promo Menarik</span></h2>
                  <Link href="/products" className="text-xs font-black text-red-700 uppercase tracking-widest">
                    Semua &rarr;
                  </Link>
                </div>
                <div className="flex gap-4 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-4">
                  {promoProducts.map((product: Product) => (
                    <div key={product._id} className="min-w-[200px] w-[200px] snap-start">
                      <ProductCard product={product} />
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Promo Banner */}
            {banners.length > 0 && (
              <section>
                <PromoBanner banners={banners} />
              </section>
            )}

            {/* Best Sellers - Horizontal Scroll */}
            {bestSellers.length > 0 && (
              <section className="bg-slate-50 -mx-6 px-6 py-10 rounded-[3rem]">
                <div className="flex items-center justify-between mb-6">
                  <h2 className="text-xl font-black text-slate-900 tracking-tight inline-flex items-center gap-2"><Flame className="w-5 h-5 text-amber-500 shrink-0" /><span>Paling Laris</span></h2>
                  <Link href="/products" className="text-xs font-black text-red-700 uppercase tracking-widest">
                    Semua &rarr;
                  </Link>
                </div>
                <div className="flex gap-4 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-4">
                  {bestSellers.map((product: Product) => (
                    <div key={product._id} className="min-w-[200px] w-[200px] snap-start">
                      <ProductCard product={product} forceBestSellerBadge />
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Services - Horizontal Scroll */}
            {services.length > 0 && (
              <section>
                <div className="flex items-center justify-between mb-6">
                  <h2 className="text-xl font-black text-slate-900 tracking-tight inline-flex items-center gap-2"><Wrench className="w-5 h-5 text-purple-600 shrink-0" /><span>Jasa Kalurahan</span></h2>
                  <Link href="/services" className="text-xs font-black text-red-700 uppercase tracking-widest">
                    Semua &rarr;
                  </Link>
                </div>
                <div className="flex gap-4 overflow-x-auto no-scrollbar snap-x snap-mandatory">
                  {services.map((service: Service) => (
                    <div key={service._id} className="min-w-[280px] w-[280px] snap-start">
                      <ServiceCard service={service} />
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Regular Products */}
            <section>
              <div className="flex items-center justify-between mb-6">
                <div>
                  <div className="flex items-center gap-1 mb-1">
                    <BadgeCheck className="w-3 h-3 text-blue-500" />
                    <span className="text-blue-600 text-[8px] font-black uppercase tracking-wider">Terverifikasi Kalurahan</span>
                  </div>
                  <h2 className="text-xl font-black text-slate-900 tracking-tight inline-flex items-center gap-2"><ShieldCheck className="w-5 h-5 text-red-600 shrink-0" /><span>Produk UMKM</span></h2>
                </div>
                <Link href="/products" className="text-xs font-black text-red-700 uppercase tracking-widest">
                  Semua &rarr;
                </Link>
              </div>

              <div className="grid grid-cols-2 gap-4">
                {products.slice(0, 8).map((product: Product) => (
                  <ProductCard key={product._id} product={product} />
                ))}
              </div>

              <Link href="/products" className="mt-10 block w-full text-center bg-white border-2 border-slate-100 text-slate-900 font-black py-4 rounded-2xl active:scale-95 transition-all">
                Lihat Semua Produk
              </Link>
            </section>

            {/* Village Info Section */}
            {articles.length > 0 && (
              <section className="pb-10">
                <div className="flex items-center justify-between mb-6">
                  <h2 className="text-xl font-black text-slate-900 tracking-tight inline-flex items-center gap-2"><Newspaper className="w-5 h-5 text-blue-600 shrink-0" /><span>Kabar Kalurahan</span></h2>
                  <Link href="/info" className="text-xs font-black text-red-700 uppercase tracking-widest">
                    Semua &rarr;
                  </Link>
                </div>
                <div className="flex gap-4 overflow-x-auto no-scrollbar snap-x snap-mandatory">
                  {articles.map((article: Article) => (
                    <div key={article._id} className="min-w-[280px] w-[280px] snap-start">
                      <ArticleCard article={article} />
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Inkubator Mobile CTA */}
            <section className="pb-10">
              <div className="bg-slate-900 rounded-[2.5rem] p-8 text-white relative overflow-hidden">
                <div className="relative z-10 text-center">
                   <h3 className="text-2xl font-black mb-4 inline-flex items-center justify-center gap-2">
                     <Rocket className="w-6 h-6 text-red-400" />
                     <span>Ingin Usaha Naik Kelas?</span>
                   </h3>
                   <p className="text-slate-400 text-sm mb-6 leading-relaxed">Dapatkan mentoring, bantuan modal, dan pelatihan gratis dari Inkubator UMKM Pondokrejo.</p>
                   <Link href="/inkubator" className="block w-full bg-red-600 text-white font-black py-4 rounded-2xl shadow-xl active:scale-95 transition-all">
                      Pelajari Program
                   </Link>
                </div>
                <div className="absolute top-0 right-0 w-32 h-32 bg-red-500/10 blur-2xl rounded-full -mr-16 -mt-16"></div>
              </div>
            </section>
            {/* Portal & Registration CTA */}
            <section className="pb-10">
              <div className="grid grid-cols-2 gap-3">
                <Link href="/lapak" className="bg-white border border-slate-100 rounded-2xl p-5 flex flex-col items-center justify-center text-center active:scale-95 transition-all">
                  <div className="w-11 h-11 bg-red-100 text-red-700 rounded-full flex items-center justify-center mb-2.5">
                    <Store className="w-5 h-5" />
                  </div>
                  <h4 className="font-black text-sm text-slate-900 mb-0.5">Login Penjual</h4>
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Kelola Lapak</p>
                </Link>
                <Link href="/kurir" className="bg-white border border-slate-100 rounded-2xl p-5 flex flex-col items-center justify-center text-center active:scale-95 transition-all">
                  <div className="w-11 h-11 bg-blue-100 text-blue-700 rounded-full flex items-center justify-center mb-2.5">
                    <Truck className="w-5 h-5" />
                  </div>
                  <h4 className="font-black text-sm text-slate-900 mb-0.5">Login Kurir</h4>
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Portal Tugas</p>
                </Link>
                <Link href="/mobile/register-vendor" className="bg-slate-50 border border-slate-100 rounded-2xl p-4 flex flex-col items-center justify-center text-center active:scale-95 transition-all">
                  <h4 className="font-black text-xs text-slate-700 mb-0.5">Daftar Penjual Baru</h4>
                  <p className="text-[10px] font-bold text-slate-400">Buka UMKM</p>
                </Link>
                <Link href="/mobile/register-courier" className="bg-slate-50 border border-slate-100 rounded-2xl p-4 flex flex-col items-center justify-center text-center active:scale-95 transition-all">
                  <h4 className="font-black text-xs text-slate-700 mb-0.5">Daftar Kurir Baru</h4>
                  <p className="text-[10px] font-bold text-slate-400">Gabung Kurir</p>
                </Link>
              </div>
              <div className="mt-3">
                <InstallGuideDialog variant="card" hideWhenStandalone />
              </div>
              {csWaHref && (
                <a
                  href={csWaHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-3 flex items-center gap-3 rounded-2xl border border-green-200 bg-green-50 p-4 text-green-900 active:scale-95 transition-all"
                >
                  <div className="w-10 h-10 rounded-xl bg-green-600 text-white flex items-center justify-center shrink-0">
                    <MessageCircle className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-black text-sm leading-tight">Hubungi Admin / CS PAWON</p>
                    <p className="text-[11px] font-bold text-green-800/90 mt-0.5">
                      Tanya pesanan, produk, atau kendala lewat WhatsApp
                    </p>
                  </div>
                </a>
              )}
              <div className="mt-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] font-bold text-slate-500">
                <Link href="/manual/pembeli" className="hover:text-red-600">Panduan Pembeli</Link>
                <span aria-hidden="true">·</span>
                <Link href="/manual/penjual" className="hover:text-red-600">Panduan Penjual</Link>
                <span aria-hidden="true">·</span>
                <Link href="/manual/kurir" className="hover:text-red-600">Panduan Kurir</Link>
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
