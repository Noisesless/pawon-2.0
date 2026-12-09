import { describe, it, expect } from 'vitest'
import {
  resolveCategoryTargetType,
  filterCategoriesForForm,
  getActiveStorefrontCategories,
  getActiveProductFilterCategories,
  getActiveServiceFilterCategories,
  getCategoryStorefrontHref,
  CategoryLike,
} from '@/lib/categories'

const SAMPLE_CATEGORIES: CategoryLike[] = [
  { _id: 'c-elek', name: 'Elektronik', slug: 'elektronik', productCount: 0, serviceCount: 0 },
  { _id: 'c-foto', name: 'Fotografer', slug: 'fotografer', productCount: 0, serviceCount: 0 },
  { _id: 'c-ac', name: 'Servis AC', slug: 'servis-ac', productCount: 0, serviceCount: 0 },
  { _id: 'c-tek', name: 'Jasa Teknisi', slug: 'jasa-teknisi', productCount: 0, serviceCount: 1 },
  { _id: 'c-kul', name: 'Kuliner', slug: 'kuliner', productCount: 18, serviceCount: 0 },
  { _id: 'c-mr', name: 'Makanan Ringan', slug: 'makanan-ringan', productCount: 8, serviceCount: 0 },
  { _id: 'c-lain', name: 'Produk Lainnya', slug: 'produk-lainnya', productCount: 1, serviceCount: 0 },
  {
    _id: 'c-all',
    name: 'Paket Acara',
    slug: 'paket-acara',
    targetType: 'all',
    productCount: 2,
    serviceCount: 1,
  },
]

describe('Category classification & storefront filters', () => {
  it('infers targetType from explicit value or legacy service slugs', () => {
    expect(resolveCategoryTargetType({ slug: 'servis-ac' })).toBe('service')
    expect(resolveCategoryTargetType({ slug: 'fotografer' })).toBe('service')
    expect(resolveCategoryTargetType({ slug: 'kuliner' })).toBe('product')
    expect(
      resolveCategoryTargetType({ slug: 'custom', targetType: 'service' })
    ).toBe('service')
    expect(
      resolveCategoryTargetType({ slug: 'paket-acara', targetType: 'all' })
    ).toBe('all')
  })

  it('keeps Admin and Seller product/service category forms consistent and excludes mismatched types', () => {
    const productChoices = filterCategoriesForForm(SAMPLE_CATEGORIES, 'product')
    const productSlugs = productChoices.map((c) => c.slug)
    expect(productSlugs).toContain('kuliner')
    expect(productSlugs).toContain('elektronik')
    expect(productSlugs).toContain('paket-acara')
    expect(productSlugs).not.toContain('servis-ac')
    expect(productSlugs).not.toContain('fotografer')
    expect(productSlugs).not.toContain('jasa-teknisi')

    // Preserves already-selected legacy category on edit even if it belongs to service
    const withSelectedLegacy = filterCategoriesForForm(
      SAMPLE_CATEGORIES,
      'product',
      ['c-ac']
    )
    expect(withSelectedLegacy.map((c) => c.slug)).toContain('servis-ac')

    const serviceChoices = filterCategoriesForForm(SAMPLE_CATEGORIES, 'service')
    const serviceSlugs = serviceChoices.map((c) => c.slug)
    expect(serviceSlugs).toContain('servis-ac')
    expect(serviceSlugs).toContain('jasa-teknisi')
    expect(serviceSlugs).toContain('paket-acara')
    expect(serviceSlugs).not.toContain('kuliner')
    expect(serviceSlugs).not.toContain('makanan-ringan')
  })

  it('orders storefront and product filter categories by active item count and drops empty categories', () => {
    const storefront = getActiveStorefrontCategories(SAMPLE_CATEGORIES)
    expect(storefront.map((c) => c.slug)).toEqual([
      'kuliner',
      'makanan-ringan',
      'paket-acara',
      'jasa-teknisi',
      'produk-lainnya',
    ])

    const prodFilters = getActiveProductFilterCategories(SAMPLE_CATEGORIES)
    expect(prodFilters.map((c) => c.slug)).toEqual([
      'kuliner',
      'makanan-ringan',
      'paket-acara',
      'produk-lainnya',
    ])

    const svcFilters = getActiveServiceFilterCategories(SAMPLE_CATEGORIES)
    expect(svcFilters[0].slug).toBe('jasa-teknisi')
    expect(svcFilters.map((c) => c.slug)).not.toContain('kuliner')

    expect(getCategoryStorefrontHref({ _id: '1', name: 'Kuliner', slug: 'kuliner', productCount: 5, serviceCount: 0 })).toBe('/products?category=kuliner')
    expect(getCategoryStorefrontHref({ _id: '2', name: 'Jasa Teknisi', slug: 'jasa-teknisi', productCount: 0, serviceCount: 2 })).toBe('/services?category=jasa-teknisi')
    expect(getCategoryStorefrontHref({ _id: '3', name: 'Servis AC', slug: 'servis-ac', productCount: 0, serviceCount: 0 }, true)).toBe('/mobile/services?category=servis-ac')
  })
})
