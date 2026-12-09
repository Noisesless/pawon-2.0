export type CategoryTargetType = 'product' | 'service' | 'all'

export interface CategoryLike {
  _id: string
  name: string
  slug: string
  targetType?: CategoryTargetType | null
  productCount?: number
  serviceCount?: number
}

/**
 * Fallback slug classification for legacy Sanity categories created before targetType existed.
 */
export const LEGACY_SERVICE_CATEGORY_SLUGS = new Set([
  'jasa-teknisi',
  'kesehatan-kebugaran',
  'instalasi-internet',
  'servis-mobil',
  'servis-motor',
  'tambal-ban',
  'servis-mesin-cuci',
  'servis-listrik',
  'servis-hp',
  'servis-ac',
  'fotografer',
  'video-shooting',
  'jasa-lainnya',
])

export function resolveCategoryTargetType(cat: {
  slug?: string | null
  targetType?: string | null
}): CategoryTargetType {
  if (
    cat.targetType === 'product' ||
    cat.targetType === 'service' ||
    cat.targetType === 'all'
  ) {
    return cat.targetType
  }
  const cleanSlug = String(cat.slug || '').trim().toLowerCase()
  return LEGACY_SERVICE_CATEGORY_SLUGS.has(cleanSlug) ? 'service' : 'product'
}

export function filterCategoriesForForm<T extends CategoryLike>(
  categories: T[],
  kind: 'product' | 'service',
  selectedIds: string[] = []
): T[] {
  const selectedSet = new Set(selectedIds.filter(Boolean))
  return [...categories]
    .filter((cat) => {
      if (selectedSet.has(cat._id)) return true
      const tt = resolveCategoryTargetType(cat)
      return tt === kind || tt === 'all'
    })
    .sort((a, b) =>
      String(a.name || '').localeCompare(String(b.name || ''), 'id')
    )
}

export function getActiveStorefrontCategories<T extends CategoryLike>(
  categories: T[]
): T[] {
  return [...categories]
    .filter(
      (cat) =>
        (Number(cat.productCount) || 0) + (Number(cat.serviceCount) || 0) > 0
    )
    .sort((a, b) => {
      const totalB =
        (Number(b.productCount) || 0) + (Number(b.serviceCount) || 0)
      const totalA =
        (Number(a.productCount) || 0) + (Number(a.serviceCount) || 0)
      if (totalB !== totalA) return totalB - totalA
      return String(a.name || '').localeCompare(String(b.name || ''), 'id')
    })
}

export function getActiveProductFilterCategories<T extends CategoryLike>(
  categories: T[]
): T[] {
  return [...categories]
    .filter((cat) => (Number(cat.productCount) || 0) > 0)
    .sort((a, b) => {
      const diff =
        (Number(b.productCount) || 0) - (Number(a.productCount) || 0)
      return diff !== 0
        ? diff
        : String(a.name || '').localeCompare(String(b.name || ''), 'id')
    })
}

export function getActiveServiceFilterCategories<T extends CategoryLike>(
  categories: T[]
): T[] {
  return [...categories]
    .filter((cat) => {
      const sCount = Number(cat.serviceCount) || 0
      const tt = resolveCategoryTargetType(cat)
      return sCount > 0 || tt === 'service' || tt === 'all'
    })
    .sort((a, b) => {
      const diff =
        (Number(b.serviceCount) || 0) - (Number(a.serviceCount) || 0)
      return diff !== 0
        ? diff
        : String(a.name || '').localeCompare(String(b.name || ''), 'id')
    })
}

export function getCategoryStorefrontHref(
  cat: CategoryLike,
  mobile = false
): string {
  const pCount = Number(cat.productCount) || 0
  const sCount = Number(cat.serviceCount) || 0
  const isServiceRoute =
    (sCount > 0 && pCount === 0) ||
    (pCount === 0 && resolveCategoryTargetType(cat) === 'service')
  const prefix = mobile ? '/mobile' : ''
  const path = isServiceRoute ? '/services' : '/products'
  return `${prefix}${path}?category=${encodeURIComponent(cat.slug)}`
}
