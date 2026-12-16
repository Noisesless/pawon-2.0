import { describe, it, expect } from 'vitest'
import { computeDynamicBestSellers, computeRelatedBestSellers } from '@/lib/bestSellers'
import { Product } from '@/types'

const makeProd = (
  id: string,
  name: string,
  isOpen = true,
  isBestSeller = false,
  catSlug?: string,
  stock = 10
): Product => ({
  _id: id,
  name,
  slug: id,
  price: 20000,
  stock,
  image: {} as any,
  isBestSeller,
  categories: catSlug ? [{ _id: catSlug, name: catSlug, slug: catSlug }] : [],
  vendor: {
    _id: `v-${id}`,
    name: `Toko ${id}`,
    slug: `toko-${id}`,
    phone: '081234',
    isOpen,
  },
})

describe('computeDynamicBestSellers', () => {
  it('ranks products dynamically by order frequency & quantity, excluding closed shops', () => {
    const products = [
      makeProd('p1', 'Ayam Goreng', true, false),
      makeProd('p2', 'Ayam Bakar', true, false),
      makeProd('p3', 'Warung Tutup', false, true),
      makeProd('p4', 'Manual Best', true, true),
    ]

    const orders = [
      { items: [{ productId: 'p2', quantity: 2 }, { productId: 'p3', quantity: 5 }] },
      { items: [{ productId: 'p2', quantity: 1 }] },
      { items: [{ productId: 'p1', quantity: 3 }] },
    ]

    const result = computeDynamicBestSellers(products, orders, 8)
    expect(result.map((p) => p._id)).toEqual(['p2', 'p1', 'p4'])
  })
})

describe('computeRelatedBestSellers', () => {
  it('prioritizes same-category best sellers first, excludes self & closed shops, and fills with other best sellers', () => {
    const current = makeProd('p0', 'Siomay Ayam', true, false, 'kuliner')
    const products = [
      current,
      makeProd('p1', 'Batagor', true, false, 'kuliner'),
      makeProd('p2', 'Pentol Kuah', true, true, 'kuliner'),
      makeProd('p3', 'Batik Tutup', false, true, 'kuliner'),
      makeProd('p4', 'Kopi Bubuk', true, true, 'minuman'),
      makeProd('p5', 'Stok Kosong', true, true, 'kuliner', 0),
    ]
    const orders = [
      { items: [{ productId: 'p4', quantity: 10 }] },
      { items: [{ productId: 'p5', quantity: 20 }] },
      { items: [{ productId: 'p1', quantity: 3 }] },
    ]

    const result = computeRelatedBestSellers(current, products, orders, 4)
    expect(result.map((p) => p._id)).toEqual(['p1', 'p2', 'p4'])
  })

  it('excludes zero-stock products from dynamic best sellers', () => {
    const products = [
      makeProd('p1', 'Stok Habis', true, true, 'kuliner', 0),
      makeProd('p2', 'Ready', true, false, 'kuliner', 5),
    ]
    const orders = [
      { items: [{ productId: 'p1', quantity: 99 }] },
      { items: [{ productId: 'p2', quantity: 1 }] },
    ]

    const result = computeDynamicBestSellers(products, orders, 8)
    expect(result.map((p) => p._id)).toEqual(['p2'])
  })
})
