import type { Metadata } from 'next'
import AdminManualClient from './_components/AdminManualClient'

export const metadata: Metadata = {
  title: 'Buku Panduan Admin',
  description: 'Panduan operasional internal Pusat Kendali Admin PAWON Pondokrejo.',
  robots: { index: false, follow: false },
}

export default function AdminManualPage() {
  return <AdminManualClient />
}
