'use client'

import AppErrorFallback from '@/components/AppErrorFallback'

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  return (
    <html lang="id">
      <body className="min-h-screen bg-slate-50 text-slate-900 font-sans antialiased">
        <AppErrorFallback error={error} reset={reset} />
      </body>
    </html>
  )
}
