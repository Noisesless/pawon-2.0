'use client'

import { useState, useEffect, useRef, useTransition } from 'react'
import { useRouter, useSearchParams, usePathname } from 'next/navigation'
import { Search, Loader2, X } from 'lucide-react'

export default function SearchFilter() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const pathname = usePathname()
  const [isPending, startTransition] = useTransition()

  const currentQuery = searchParams.get('q') || ''
  const [query, setQuery] = useState(currentQuery)
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Sinkronkan input saat URL berubah dari luar (mis. klik kategori atau reset filter)
  // dan batalkan timer debounce tertunda agar tidak menimpa navigasi terbaru.
  useEffect(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current)
      debounceTimerRef.current = null
    }
    setQuery(currentQuery)
  }, [currentQuery])

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current)
      }
    }
  }, [])

  const applySearch = (nextValue: string) => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current)
    }
    const cleanNext = nextValue.trim()
    debounceTimerRef.current = setTimeout(() => {
      debounceTimerRef.current = null
      const params = new URLSearchParams(searchParams.toString())
      if (cleanNext) {
        params.set('q', cleanNext)
      } else {
        params.delete('q')
      }
      const queryString = params.toString()
      const url = queryString ? `${pathname}?${queryString}` : pathname
      startTransition(() => {
        router.replace(url, { scroll: false })
      })
    }, 400)
  }

  return (
    <div className="relative w-full max-w-lg mx-auto">
      <div className="relative group">
        <input
          type="text"
          className="w-full p-4 pl-12 pr-12 bg-white border-2 border-gray-100 rounded-3xl focus:border-red-500 focus:ring-4 focus:ring-red-500/10 outline-none transition-all shadow-sm font-bold text-slate-900 placeholder:text-slate-300"
          placeholder="Cari produk desa..."
          value={query}
          onChange={(e) => {
            const val = e.target.value
            setQuery(val)
            applySearch(val)
          }}
        />
        <Search className={`absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 transition-colors ${isPending ? 'text-red-500' : 'text-slate-400'}`} />
        
        <div className="absolute right-4 top-1/2 -translate-y-1/2 flex items-center gap-2">
          {isPending && <Loader2 className="w-4 h-4 animate-spin text-red-500" />}
          {query && !isPending && (
            <button
              type="button"
              aria-label="Hapus pencarian"
              onClick={() => {
                setQuery('')
                applySearch('')
              }}
              className="p-1 hover:bg-slate-100 rounded-full text-slate-400"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
