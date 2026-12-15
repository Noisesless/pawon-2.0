import { getProducts, getCategories } from "@/db/queries";
import { getActiveProductFilterCategories } from "@/lib/categories";
import ProductCard from "@/components/ProductCard";
import SearchFilter from "@/components/SearchFilter";
import { Product, Category } from "@/types";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { Suspense } from "react";

export const dynamic = "force-dynamic";

interface Props {
  searchParams: Promise<{ 
    q?: string;
    category?: string;
  }>;
}

export default async function MobileProductsPage({ searchParams }: Props) {
  const { q: search, category } = await searchParams;

  const [products, categories] = await Promise.all([
    getProducts({
      search: search || null,
      category: category || null,
      minPrice: null,
      maxPrice: null,
    }) as Promise<Product[]>,
    getCategories() as Promise<Category[]>,
  ]);

  const productCategories = getActiveProductFilterCategories(categories || []);

  return (
    <div className="flex flex-col min-h-screen">
      {/* Mobile Header */}
      <header className="sticky top-0 bg-white/80 backdrop-blur-md z-40 border-b border-slate-100 p-4">
        <div className="flex items-center gap-3 mb-6">
          <Link href="/" className="p-2 rounded-xl bg-slate-50 text-slate-900 active:scale-90 transition-all flex-shrink-0">
            <ChevronLeft className="w-6 h-6" />
          </Link>
          <div className="flex-grow">
            <Suspense fallback={<div className="h-10 bg-slate-100 rounded-2xl animate-pulse" />}>
              <SearchFilter />
            </Suspense>
          </div>
        </div>

        {/* Categories Horizontal Scroll */}
        <div className="flex gap-2 overflow-x-auto no-scrollbar pb-4">
          <Link 
            href="/products"
            prefetch={false}
            className={`px-4 py-2 rounded-full text-xs font-black whitespace-nowrap transition-all ${!category ? 'bg-red-600 text-white shadow-lg shadow-red-600/20' : 'bg-slate-100 text-slate-500'}`}
          >
            Semua
          </Link>
          {productCategories.map((cat) => (
            <Link
              key={cat._id}
              prefetch={false}
              href={`/products?${new URLSearchParams({
                category: cat.slug,
                ...(search && { q: search }),
              }).toString()}`}
              className={`px-4 py-2 rounded-full text-xs font-black whitespace-nowrap transition-all ${category === cat.slug ? 'bg-red-600 text-white shadow-lg shadow-red-600/20' : 'bg-slate-100 text-slate-500'}`}
            >
              {cat.name}
            </Link>
          ))}
        </div>
      </header>

      <main className="p-4 flex-grow">
        <div className="grid grid-cols-2 gap-4">
          {products.map((product: Product) => (
            <ProductCard key={product._id} product={product} />
          ))}
        </div>

        {products.length === 0 && (
          <div className="py-32 text-center">
            <p className="text-slate-400 font-bold">Produk tidak ditemukan.</p>
          </div>
        )}
      </main>
    </div>
  );
}
