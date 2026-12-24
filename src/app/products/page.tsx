import type { Metadata } from "next";
import { getProducts, getCategories } from "@/db/queries";
import { getActiveProductFilterCategories } from "@/lib/categories";
import ProductCard from "@/components/ProductCard";
import { Product, Category } from "@/types";
import Link from "next/link";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Produk UMKM",
  description:
    "Jelajahi produk kuliner, makanan ringan, hasil tani, dan kerajinan UMKM warga Kalurahan Pondokrejo, Tempel, Sleman.",
  alternates: { canonical: "/products" },
  openGraph: {
    type: "website",
    title: "Produk UMKM | PAWON Pasar Warga Pondokrejo",
    description:
      "Belanja produk UMKM lokal warga Pondokrejo dengan pengantaran kurir kalurahan.",
    url: "/products",
  },
  twitter: {
    card: "summary_large_image",
    title: "Produk UMKM | PAWON Pasar Warga Pondokrejo",
    description:
      "Belanja produk UMKM lokal warga Pondokrejo dengan pengantaran kurir kalurahan.",
  },
};

interface Props {
  searchParams: Promise<{ 
    q?: string;
    category?: string;
    minPrice?: string;
    maxPrice?: string;
  }>;
}

export default async function ProductsPage({ searchParams }: Props) {
  const { q: search, category, minPrice, maxPrice } = await searchParams;
  const parsedMinPrice = minPrice ? parseInt(minPrice, 10) : NaN;
  const parsedMaxPrice = maxPrice ? parseInt(maxPrice, 10) : NaN;

  const [products, categories] = await Promise.all([
    getProducts({
      search: search || null,
      category: category || null,
      minPrice: Number.isFinite(parsedMinPrice) ? parsedMinPrice : null,
      maxPrice: Number.isFinite(parsedMaxPrice) ? parsedMaxPrice : null,
    }) as Promise<Product[]>,
    getCategories() as Promise<Category[]>,
  ]);

  const productCategories = getActiveProductFilterCategories(categories || []);

  return (
    <div className="container mx-auto px-4 py-12">
      <div className="flex flex-col lg:flex-row gap-12">
        {/* Sidebar Filter */}
        <aside className="lg:w-1/4 space-y-8">
          <div>
            <h2 className="text-xl font-black text-slate-900 mb-6 flex items-center gap-2">
              <span className="w-1.5 h-6 bg-red-600 rounded-full"></span>
              Filter Produk
            </h2>
            
            <div className="space-y-8">
              {/* Category Filter */}
              <div>
                <h3 className="text-sm font-black uppercase tracking-widest text-slate-400 mb-4">Kategori</h3>
                <div className="flex flex-col gap-2">
                  <Link 
                    href="/products"
                    prefetch={false}
                    className={`px-4 py-2.5 rounded-xl font-bold transition-all ${!category ? 'bg-red-600 text-white shadow-lg shadow-red-600/20' : 'bg-white text-slate-600 hover:bg-slate-50 border border-slate-100'}`}
                  >
                    Semua Produk
                  </Link>
                  {productCategories.map((cat) => (
                    <Link
                      key={cat._id}
                      prefetch={false}
                      href={`/products?${new URLSearchParams({ 
                        ...(search && { q: search }),
                        category: cat.slug,
                        ...(minPrice && { minPrice }),
                        ...(maxPrice && { maxPrice })
                      }).toString()}`}
                      className={`px-4 py-2.5 rounded-xl font-bold transition-all flex items-center justify-between gap-2 ${category === cat.slug ? 'bg-red-600 text-white shadow-lg shadow-red-600/20' : 'bg-white text-slate-600 hover:bg-slate-50 border border-slate-100'}`}
                    >
                      <span>{cat.name}</span>
                      {typeof cat.productCount === 'number' && (
                        <span className={`text-xs font-black ${category === cat.slug ? 'text-white/90' : 'text-slate-400'}`}>
                          {cat.productCount}
                        </span>
                      )}
                    </Link>
                  ))}
                </div>
              </div>

              {/* Price Filter (Simplified as links for now) */}
              <div>
                <h3 className="text-sm font-black uppercase tracking-widest text-slate-400 mb-4">Rentang Harga</h3>
                <div className="flex flex-col gap-2">
                  {[
                    { label: 'Di bawah Rp50rb', min: 0, max: 50000 },
                    { label: 'Rp50rb - Rp200rb', min: 50000, max: 200000 },
                    { label: 'Di atas Rp200rb', min: 200000, max: 10000000 },
                  ].map((range) => (
                    <Link
                      key={range.label}
                      href={`/products?${new URLSearchParams({ 
                        ...(search && { q: search }),
                        ...(category && { category }),
                        minPrice: range.min.toString(),
                        maxPrice: range.max.toString()
                      }).toString()}`}
                      className={`px-4 py-2.5 rounded-xl font-bold transition-all ${minPrice === range.min.toString() && maxPrice === range.max.toString() ? 'bg-red-600 text-white shadow-lg shadow-red-600/20' : 'bg-white text-slate-600 hover:bg-slate-50 border border-slate-100'}`}
                    >
                      {range.label}
                    </Link>
                  ))}
                </div>
              </div>

              <Link 
                href="/products"
                className="block text-center text-sm font-bold text-slate-400 hover:text-red-700 transition-colors py-4 border-t border-slate-100"
              >
                Reset Semua Filter
              </Link>
            </div>
          </div>
        </aside>

        {/* Product Grid */}
        <main className="lg:w-3/4">
          <div className="flex items-center justify-between mb-10">
            <div>
              <h1 className="text-3xl font-black text-slate-900 tracking-tight">
                {category ? (categories.find(c => c.slug === category)?.name || 'Kategori Produk') : 'Semua Produk'}
              </h1>
              <p className="text-slate-500 font-medium">Menampilkan {products.length} produk pilihan</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-6 auto-rows-fr">
            {products.map((product: Product) => (
              <ProductCard key={product._id} product={product} />
            ))}
            {products.length === 0 && (
              <div className="col-span-full py-32 text-center bg-white rounded-[3rem] border-2 border-dashed border-slate-200">
                <p className="text-slate-400 font-bold text-xl">Tidak ada produk yang sesuai kriteria.</p>
                <Link href="/products" className="mt-4 inline-block text-red-700 font-bold hover:underline">
                  Lihat Semua Produk
                </Link>
              </div>
            )}
          </div>
          
          {/* Pagination Placeholder (Since it's 4x4, we limit to 16 for now) */}
          {products.length === 16 && (
            <div className="mt-16 text-center">
              <button className="bg-white border-2 border-slate-200 text-slate-900 font-black py-4 px-10 rounded-2xl hover:bg-slate-50 transition-all active:scale-95 shadow-lg shadow-slate-100">
                Muat Lebih Banyak
              </button>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
