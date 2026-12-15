/**
 * Kerangka muat cepat (skeleton) halaman katalog desktop & mobile agar saat
 * jaringan seluler lambat layar tidak terlihat putih polos.
 */
export default function CatalogSkeleton({
  variant = 'desktop',
  mode = 'products',
}: {
  variant?: 'desktop' | 'mobile'
  mode?: 'products' | 'categories'
}) {
  const count = variant === 'mobile' ? 6 : 8

  if (variant === 'mobile') {
    return (
      <div className="flex flex-col min-h-screen bg-white p-4 animate-pulse">
        <div className="h-11 rounded-2xl bg-slate-100 mb-4" />
        {mode === 'products' && (
          <div className="flex gap-2 mb-6">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-8 w-20 rounded-full bg-slate-100 shrink-0" />
            ))}
          </div>
        )}
        <div className={`grid ${mode === 'categories' ? 'grid-cols-1 gap-5' : 'grid-cols-2 gap-4'}`}>
          {Array.from({ length: count }).map((_, idx) => (
            <div
              key={idx}
              className={`${mode === 'categories' ? 'h-48 rounded-[2.5rem]' : 'h-64 rounded-3xl'} bg-slate-100`}
            />
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="container mx-auto px-4 py-12 animate-pulse">
      <div className="h-10 w-60 rounded-2xl bg-slate-200 mb-8" />
      <div
        className={`grid gap-6 ${
          mode === 'categories'
            ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
            : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
        }`}
      >
        {Array.from({ length: count }).map((_, idx) => (
          <div
            key={idx}
            className={`${mode === 'categories' ? 'h-80 rounded-[3rem]' : 'h-80 rounded-3xl'} bg-slate-100`}
          />
        ))}
      </div>
    </div>
  )
}
