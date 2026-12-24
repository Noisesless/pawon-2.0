import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Daftar Lapak UMKM & Jasa',
  description:
    'Daftarkan produk UMKM atau layanan jasa warga Anda di Pasar Warga Pondokrejo (PAWON), Tempel, Sleman.',
  alternates: { canonical: '/register-vendor' },
  openGraph: {
    type: 'website',
    title: 'Daftar Lapak UMKM & Jasa | PAWON Pasar Warga Pondokrejo',
    description:
      'Bergabung sebagai mitra penjual produk atau penyedia jasa resmi Kalurahan Pondokrejo.',
    url: '/register-vendor',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Daftar Lapak UMKM & Jasa | PAWON Pasar Warga Pondokrejo',
    description:
      'Bergabung sebagai mitra penjual produk atau penyedia jasa resmi Kalurahan Pondokrejo.',
  },
}

export default function RegisterVendorLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return children
}
