import { defineField, defineType } from 'sanity'
import { StarIcon } from '@sanity/icons'

export const reviewType = defineType({
  name: 'review',
  title: 'Ulasan & Bintang',
  type: 'document',
  icon: StarIcon,
  fields: [
    defineField({
      name: 'order',
      title: 'Pesanan',
      type: 'reference',
      to: [{ type: 'order' }],
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: 'orderNumber',
      title: 'Nomor Pesanan',
      type: 'string',
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: 'targetType',
      title: 'Target Penilaian',
      type: 'string',
      options: {
        list: [
          { title: 'Toko / Penjual UMKM', value: 'vendor' },
          { title: 'Kurir Kalurahan', value: 'courier' },
        ],
        layout: 'radio',
      },
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: 'vendor',
      title: 'Penjual (UMKM)',
      type: 'reference',
      to: [{ type: 'vendor' }],
      hidden: ({ document }) => document?.targetType !== 'vendor',
    }),
    defineField({
      name: 'courier',
      title: 'Kurir',
      type: 'reference',
      to: [{ type: 'courier' }],
      hidden: ({ document }) => document?.targetType !== 'courier',
    }),
    defineField({
      name: 'reviewerName',
      title: 'Nama Pembeli',
      type: 'string',
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: 'reviewerPhone',
      title: 'WhatsApp Pembeli',
      type: 'string',
    }),
    defineField({
      name: 'rating',
      title: 'Bintang (1-5)',
      type: 'number',
      validation: (rule) => rule.required().min(1).max(5),
    }),
    defineField({
      name: 'comment',
      title: 'Komentar Ulasan',
      type: 'text',
      rows: 3,
    }),
  ],
  preview: {
    select: {
      reviewerName: 'reviewerName',
      rating: 'rating',
      targetType: 'targetType',
      orderNumber: 'orderNumber',
    },
    prepare({ reviewerName, rating, targetType, orderNumber }) {
      const target = targetType === 'courier' ? 'Kurir' : 'Toko'
      return {
        title: `${rating || 5}/5 (${target}) - ${reviewerName || 'Warga'}`,
        subtitle: orderNumber || '',
      }
    },
  },
})
