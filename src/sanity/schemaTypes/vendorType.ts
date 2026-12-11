import { defineField, defineType } from 'sanity'
import { UserIcon } from '@sanity/icons'

export const vendorType = defineType({
  name: 'vendor',
  title: 'Penjual (UMKM)',
  type: 'document',
  icon: UserIcon,
  fields: [
    defineField({
      name: 'name',
      type: 'string',
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: 'slug',
      type: 'slug',
      options: { source: 'name' },
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: 'logo',
      type: 'image',
      options: { hotspot: true },
    }),
    defineField({
      name: 'description',
      type: 'text',
    }),
    defineField({
      name: 'phone',
      title: 'Nomor WhatsApp',
      type: 'string',
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: 'pin',
      title: 'PIN Akses Portal',
      type: 'string',
      description: 'PIN rahasia (4-6 digit) untuk login ke portal penjual.',
      validation: (rule) => rule.min(4).max(6),
    }),
    defineField({
      name: 'address',
      type: 'string',
    }),
    defineField({
      name: 'isOpen',
      title: 'Status Toko Buka',
      type: 'boolean',
      initialValue: true,
      description: 'Matikan ini jika toko sedang tutup atau libur.',
    }),
    defineField({
      name: 'closingMessage',
      title: 'Pesan Saat Tutup',
      type: 'string',
      description: 'Contoh: "Maaf, kami sedang libur Lebaran, buka kembali tanggal 10 Mei."',
      hidden: ({ document }) => !!document?.isOpen,
    }),
    defineField({
      name: 'businessType',
      title: 'Jenis Usaha',
      type: 'string',
      options: {
        list: [
          { title: 'Produk Barang', value: 'product' },
          { title: 'Jasa & Layanan', value: 'service' },
        ],
        layout: 'radio',
      },
      initialValue: 'product',
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: 'isVerified',
      title: 'Status Verifikasi',
      type: 'boolean',
      initialValue: false,
      description: 'Aktifkan ini jika UMKM sudah diverifikasi oleh Admin Kalurahan.',
    }),
    defineField({
      name: 'latitude',
      title: 'Koordinat Latitude Peta',
      type: 'number',
      description: 'Garis lintang lokasi lapak di wilayah Pondokrejo (contoh: -7.66577).',
    }),
    defineField({
      name: 'longitude',
      title: 'Koordinat Longitude Peta',
      type: 'number',
      description: 'Garis bujur lokasi lapak di wilayah Pondokrejo (contoh: 110.3059).',
    }),
    defineField({
      name: 'dusun',
      title: 'Padukuhan',
      type: 'string',
      description: 'Padukuhan resmi lokasi lapak di Kalurahan Pondokrejo.',
    }),
    defineField({
      name: 'ratingAvg',
      title: 'Rata-Rata Bintang Toko',
      type: 'number',
      initialValue: 0,
      readOnly: true,
    }),
    defineField({
      name: 'ratingCount',
      title: 'Jumlah Ulasan Toko',
      type: 'number',
      initialValue: 0,
      readOnly: true,
    }),
  ],
  preview: {
    select: {
      title: 'name',
      subtitle: 'address',
      media: 'logo',
    },
  },
})
