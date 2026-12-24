import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Daftar Mitra Kurir Desa',
  description:
    'Pendaftaran kurir resmi Kalurahan Pondokrejo untuk pengantaran produk UMKM melalui PAWON.',
  alternates: { canonical: '/register-courier' },
  openGraph: {
    type: 'website',
    title: 'Daftar Mitra Kurir Desa | PAWON Pasar Warga Pondokrejo',
    description:
      'Bergabung menjadi mitra kurir pengantar pesanan UMKM Kalurahan Pondokrejo.',
    url: '/register-courier',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Daftar Mitra Kurir Desa | PAWON Pasar Warga Pondokrejo',
    description:
      'Bergabung menjadi mitra kurir pengantar pesanan UMKM Kalurahan Pondokrejo.',
  },
}

export default function RegisterCourierLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return children
}
