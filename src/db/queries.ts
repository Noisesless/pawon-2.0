/**
 * Query layer SQL (Drizzle) pengganti GROQ Sanity — Fase 1 (read-only katalog).
 * Semua fungsi mengembalikan bentuk data yang sama dengan hasil GROQ lama
 * agar komponen & halaman tidak perlu diubah secara besar-besaran.
 */
import { eq, desc, asc, and, gt, inArray, sql } from 'drizzle-orm'
import { db } from '@/db'
import { withDbRetry } from '@/lib/dbRetry'
import {
  DEFAULT_KALURAHAN_ITEM_FEE,
  toStorefrontProductPrice,
} from '@/lib/courierFinanceEngine'
import {
  products,
  vendors,
  categories,
  productCategories,
  services,
  serviceCategories,
  couriers,
  customers,
  orders,
  orderItems,
  banners,
  articles,
  incubatorServices,
  incubatorSettings,
  appSettings,
  reviews,
} from '@/db/schema'
import type { Product, Vendor, Category, Service, Banner, Article, IncubatorService, PortableBlock } from '@/types'

const n = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v))
const b = (v: unknown): boolean => !!v

// ---------------------------------------------------------------------------
// Vendor / kategori helper
// ---------------------------------------------------------------------------
function mapVendorRow(v: typeof vendors.$inferSelect, extra?: Partial<Vendor>): Vendor {
  return {
    _id: String(v.id),
    name: v.name,
    slug: v.slug,
    phone: v.phone,
    address: v.address ?? undefined,
    dusun: v.dusun ?? null,
    logo: v.logo ?? undefined,
    description: v.description ?? undefined,
    isVerified: b(v.isVerified),
    isOpen: b(v.isOpen),
    closingMessage: v.closingMessage ?? undefined,
    ratingAvg: n(v.ratingAvg) ?? 0,
    ratingCount: v.ratingCount,
    latitude: n(v.latitude),
    longitude: n(v.longitude),
    ...extra,
  }
}

function mapCategoryRow(c: {
  id: number
  name: string
  slug: string
  targetType?: string | null
  image?: string | null
  productCount?: number
  serviceCount?: number
}): Category {
  return {
    _id: String(c.id),
    name: c.name,
    slug: c.slug,
    targetType: (c.targetType as Category['targetType']) ?? undefined,
    image: c.image ?? undefined,
    productCount: c.productCount,
    serviceCount: c.serviceCount,
  }
}

async function getCategoriesForProductIds(productIds: number[]) {
  if (productIds.length === 0) return new Map<number, Category[]>()
  const rows = await db
    .select({
      productId: productCategories.productId,
      cat: {
        id: categories.id,
        name: categories.name,
        slug: categories.slug,
        targetType: categories.targetType,
        image: categories.image,
      },
    })
    .from(productCategories)
    .innerJoin(categories, eq(productCategories.categoryId, categories.id))
    .where(inArray(productCategories.productId, productIds))
  const map = new Map<number, Category[]>()
  for (const r of rows) {
    const list = map.get(r.productId) || []
    list.push(mapCategoryRow(r.cat))
    map.set(r.productId, list)
  }
  return map
}

async function getCategoriesForServiceIds(serviceIds: number[]) {
  if (serviceIds.length === 0) return new Map<number, Category[]>()
  const rows = await db
    .select({
      serviceId: serviceCategories.serviceId,
      cat: {
        id: categories.id,
        name: categories.name,
        slug: categories.slug,
        targetType: categories.targetType,
        image: categories.image,
      },
    })
    .from(serviceCategories)
    .innerJoin(categories, eq(serviceCategories.categoryId, categories.id))
    .where(inArray(serviceCategories.serviceId, serviceIds))
  const map = new Map<number, Category[]>()
  for (const r of rows) {
    const list = map.get(r.serviceId) || []
    list.push(mapCategoryRow(r.cat))
    map.set(r.serviceId, list)
  }
  return map
}

// ---------------------------------------------------------------------------
// Products
// ---------------------------------------------------------------------------
export interface ProductQueryOptions {
  search?: string | null
  category?: string | null
  minPrice?: number | null
  maxPrice?: number | null
}

export function buildSearchLikePattern(search?: string | null): string | null {
  const trimmed = String(search || '').trim()
  if (!trimmed) return null
  const escaped = trimmed.replace(/[\\%_]/g, '\\$&')
  return `%${escaped}%`
}

export async function getStorefrontItemFee(): Promise<number> {
  try {
    const rows = await withDbRetry(() =>
      db.select({ kalurahanItemFee: appSettings.kalurahanItemFee }).from(appSettings).limit(1)
    )
    const raw = rows[0]?.kalurahanItemFee
    if (raw == null) return DEFAULT_KALURAHAN_ITEM_FEE
    const parsed = Number(raw)
    return Number.isFinite(parsed) ? Math.max(0, parsed) : DEFAULT_KALURAHAN_ITEM_FEE
  } catch {
    return DEFAULT_KALURAHAN_ITEM_FEE
  }
}

export async function getProducts(opts: ProductQueryOptions = {}): Promise<Product[]> {
  return withDbRetry(async () => {
    const itemFee = await getStorefrontItemFee()
    const conditions = [eq(vendors.isOpen, true), gt(products.stock, 0)]
    const likePattern = buildSearchLikePattern(opts.search)
    if (likePattern) conditions.push(sql`products.name LIKE ${likePattern}`)
    if (opts.category) {
      conditions.push(
        sql`EXISTS (SELECT 1 FROM product_categories pc JOIN categories c ON c.id = pc.category_id WHERE pc.product_id = products.id AND c.slug = ${opts.category})`
      )
    }
    if (opts.minPrice != null) {
      const netMin = Math.max(0, opts.minPrice - itemFee)
      conditions.push(sql`products.price >= ${netMin}`)
    }
    if (opts.maxPrice != null) {
      const netMax = Math.max(0, opts.maxPrice - itemFee)
      conditions.push(sql`products.price <= ${netMax}`)
    }

    const rows = await db
      .select({ p: products, v: vendors })
      .from(products)
      .innerJoin(vendors, eq(products.vendorId, vendors.id))
      .where(and(...conditions))
      .orderBy(desc(products.createdAt))

    const catMap = await getCategoriesForProductIds(rows.map((r) => r.p.id))
    return rows.map((r) => ({
      _id: String(r.p.id),
      name: r.p.name,
      slug: r.p.slug,
      price: toStorefrontProductPrice(n(r.p.price) ?? 0, itemFee),
      stock: r.p.stock,
      image: r.p.image ?? '',
      description: r.p.description ?? undefined,
      isBestSeller: b(r.p.isBestSeller),
      isPromo: b(r.p.isPromo),
      promoDiscount: n(r.p.promoDiscount) ?? undefined,
      vendor: mapVendorRow(r.v),
      categories: catMap.get(r.p.id) || [],
    }))
  })
}

export async function getBestSellers(limit = 8): Promise<Product[]> {
  return withDbRetry(async () => {
    const [rows, itemFee] = await Promise.all([
      db
        .select({ p: products, v: vendors })
        .from(products)
        .innerJoin(vendors, eq(products.vendorId, vendors.id))
        .where(and(eq(vendors.isOpen, true), eq(products.isBestSeller, true), gt(products.stock, 0)))
        .orderBy(desc(products.createdAt))
        .limit(limit),
      getStorefrontItemFee(),
    ])
    const catMap = await getCategoriesForProductIds(rows.map((r) => r.p.id))
    return rows.map((r) => ({
      _id: String(r.p.id),
      name: r.p.name,
      slug: r.p.slug,
      price: toStorefrontProductPrice(n(r.p.price) ?? 0, itemFee),
      stock: r.p.stock,
      image: r.p.image ?? '',
      isBestSeller: b(r.p.isBestSeller),
      isPromo: b(r.p.isPromo),
      promoDiscount: n(r.p.promoDiscount) ?? undefined,
      vendor: mapVendorRow(r.v),
      categories: catMap.get(r.p.id) || [],
    }))
  })
}

export async function getPromoProducts(limit = 8): Promise<Product[]> {
  return withDbRetry(async () => {
    const [rows, itemFee] = await Promise.all([
      db
        .select({ p: products, v: vendors })
        .from(products)
        .innerJoin(vendors, eq(products.vendorId, vendors.id))
        .where(and(eq(vendors.isOpen, true), eq(products.isPromo, true), gt(products.stock, 0)))
        .orderBy(desc(products.createdAt))
        .limit(limit),
      getStorefrontItemFee(),
    ])
    const catMap = await getCategoriesForProductIds(rows.map((r) => r.p.id))
    return rows.map((r) => ({
      _id: String(r.p.id),
      name: r.p.name,
      slug: r.p.slug,
      price: toStorefrontProductPrice(n(r.p.price) ?? 0, itemFee),
      stock: r.p.stock,
      image: r.p.image ?? '',
      isBestSeller: b(r.p.isBestSeller),
      isPromo: b(r.p.isPromo),
      promoDiscount: n(r.p.promoDiscount) ?? undefined,
      vendor: mapVendorRow(r.v),
      categories: catMap.get(r.p.id) || [],
    }))
  })
}

export async function getProductBySlug(slug: string): Promise<Product | null> {
  return withDbRetry(async () => {
    const [row, itemFee] = await Promise.all([
      db
        .select({ p: products, v: vendors })
        .from(products)
        .innerJoin(vendors, eq(products.vendorId, vendors.id))
        .where(eq(products.slug, slug))
        .limit(1),
      getStorefrontItemFee(),
    ])
    if (!row.length) return null
    const catMap = await getCategoriesForProductIds([row[0].p.id])
    const r = row[0]
    return {
      _id: String(r.p.id),
      name: r.p.name,
      slug: r.p.slug,
      price: toStorefrontProductPrice(n(r.p.price) ?? 0, itemFee),
      stock: r.p.stock,
      image: r.p.image ?? '',
      description: r.p.description ?? undefined,
      isBestSeller: b(r.p.isBestSeller),
      isPromo: b(r.p.isPromo),
      promoDiscount: n(r.p.promoDiscount) ?? undefined,
      vendor: mapVendorRow(r.v, { phone: r.v.phone, address: r.v.address ?? undefined }),
      categories: catMap.get(r.p.id) || [],
    }
  })
}

export async function getProductsByVendor(vendorSlug: string): Promise<Product[]> {
  return withDbRetry(async () => {
    const [rows, itemFee] = await Promise.all([
      db
        .select({ p: products, v: vendors })
        .from(products)
        .innerJoin(vendors, eq(products.vendorId, vendors.id))
        .where(and(eq(vendors.slug, vendorSlug), eq(vendors.isOpen, true), gt(products.stock, 0)))
        .orderBy(desc(products.createdAt)),
      getStorefrontItemFee(),
    ])
    const catMap = await getCategoriesForProductIds(rows.map((r) => r.p.id))
    return rows.map((r) => ({
      _id: String(r.p.id),
      name: r.p.name,
      slug: r.p.slug,
      price: toStorefrontProductPrice(n(r.p.price) ?? 0, itemFee),
      stock: r.p.stock,
      image: r.p.image ?? '',
      isBestSeller: b(r.p.isBestSeller),
      isPromo: b(r.p.isPromo),
      promoDiscount: n(r.p.promoDiscount) ?? undefined,
      vendor: mapVendorRow(r.v),
      categories: catMap.get(r.p.id) || [],
    }))
  })
}

// ---------------------------------------------------------------------------
// Vendors
// ---------------------------------------------------------------------------
export async function getVendors(): Promise<Vendor[]> {
  return withDbRetry(async () => {
    const rows = await db
      .select()
      .from(vendors)
      .where(and(eq(vendors.isVerified, true), eq(vendors.isOpen, true)))
      .orderBy(asc(vendors.name))
    return rows.map((v) => mapVendorRow(v))
  })
}

export async function getVendorBySlug(slug: string): Promise<Vendor | null> {
  return withDbRetry(async () => {
    const rows = await db.select().from(vendors).where(eq(vendors.slug, slug)).limit(1)
    if (!rows.length) return null
    const v = rows[0]
    return {
      ...mapVendorRow(v),
      phone: v.phone,
      pin: v.pin ?? undefined,
    }
  })
}

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------
export async function getCategories(): Promise<Category[]> {
  return withDbRetry(async () => {
    const rows = await db
      .select({
        id: categories.id,
        name: categories.name,
        slug: categories.slug,
        targetType: categories.targetType,
        image: categories.image,
        productCount: sql<number>`(SELECT COUNT(*) FROM product_categories pc JOIN products p ON p.id = pc.product_id JOIN vendors v ON v.id = p.vendor_id WHERE pc.category_id = categories.id AND v.is_open = 1 AND p.stock > 0)`,
        serviceCount: sql<number>`(SELECT COUNT(*) FROM service_categories sc JOIN services s ON s.id = sc.service_id JOIN vendors v ON v.id = s.vendor_id WHERE sc.category_id = categories.id AND v.is_open = 1)`,
      })
      .from(categories)
      .orderBy(asc(categories.name))
    return rows.map((r) => mapCategoryRow({ ...r, productCount: Number(r.productCount), serviceCount: Number(r.serviceCount) }))
  })
}

// ---------------------------------------------------------------------------
// Services
// ---------------------------------------------------------------------------
export async function getServices(opts: { search?: string | null } = {}): Promise<Service[]> {
  return withDbRetry(async () => {
    const conditions = [eq(vendors.isOpen, true)]
    const likePattern = buildSearchLikePattern(opts.search)
    if (likePattern) conditions.push(sql`services.name LIKE ${likePattern}`)
    const rows = await db
      .select({ s: services, v: vendors })
      .from(services)
      .innerJoin(vendors, eq(services.vendorId, vendors.id))
      .where(and(...conditions))
      .orderBy(desc(services.createdAt))
    const catMap = await getCategoriesForServiceIds(rows.map((r) => r.s.id))
    return rows.map((r) => ({
      _id: String(r.s.id),
      name: r.s.name,
      slug: r.s.slug,
      price: n(r.s.price) ?? 0,
      priceType: r.s.priceType as Service['priceType'],
      image: r.s.image ?? '',
      description: r.s.description ?? undefined,
      isBestSeller: b(r.s.isBestSeller),
      isPromo: b(r.s.isPromo),
      promoDiscount: n(r.s.promoDiscount) ?? undefined,
      vendor: mapVendorRow(r.v),
      categories: catMap.get(r.s.id) || [],
    }))
  })
}

export async function getServiceBySlug(slug: string): Promise<Service | null> {
  const row = await db
    .select({ s: services, v: vendors })
    .from(services)
    .innerJoin(vendors, eq(services.vendorId, vendors.id))
    .where(eq(services.slug, slug))
    .limit(1)
  if (!row.length) return null
  const r = row[0]
  const catMap = await getCategoriesForServiceIds([r.s.id])
  return {
    _id: String(r.s.id),
    name: r.s.name,
    slug: r.s.slug,
    price: n(r.s.price) ?? 0,
    priceType: r.s.priceType as Service['priceType'],
    image: r.s.image ?? '',
    description: r.s.description ?? undefined,
    isBestSeller: b(r.s.isBestSeller),
    isPromo: b(r.s.isPromo),
    promoDiscount: n(r.s.promoDiscount) ?? undefined,
    vendor: mapVendorRow(r.v, { phone: r.v.phone, address: r.v.address ?? undefined }),
    categories: catMap.get(r.s.id) || [],
  }
}

export async function getServicesByVendor(vendorSlug: string): Promise<Service[]> {
  const rows = await db
    .select({ s: services, v: vendors })
    .from(services)
    .innerJoin(vendors, eq(services.vendorId, vendors.id))
    .where(and(eq(vendors.slug, vendorSlug), eq(vendors.isOpen, true)))
    .orderBy(desc(services.createdAt))
  const catMap = await getCategoriesForServiceIds(rows.map((r) => r.s.id))
  return rows.map((r) => ({
    _id: String(r.s.id),
    name: r.s.name,
    slug: r.s.slug,
    price: n(r.s.price) ?? 0,
    priceType: r.s.priceType as Service['priceType'],
    image: r.s.image ?? '',
    description: r.s.description ?? undefined,
    isBestSeller: b(r.s.isBestSeller),
    isPromo: b(r.s.isPromo),
    promoDiscount: n(r.s.promoDiscount) ?? undefined,
    vendor: mapVendorRow(r.v),
    categories: catMap.get(r.s.id) || [],
  }))
}

// ---------------------------------------------------------------------------
// Banners
// ---------------------------------------------------------------------------
export async function getBanners(): Promise<Banner[]> {
  return withDbRetry(async () => {
    const rows = await db
      .select()
      .from(banners)
      .where(eq(banners.isActive, true))
      .orderBy(desc(banners.createdAt))
    return rows.map((r) => ({
      _id: String(r.id),
      title: r.title,
      imageDesktop: r.imageDesktop ?? '',
      imageMobile: r.imageMobile ?? '',
      link: r.link ?? undefined,
    }))
  })
}

// ---------------------------------------------------------------------------
// Articles
// ---------------------------------------------------------------------------
function mapArticle(a: typeof articles.$inferSelect): Article {
  return {
    _id: String(a.id),
    title: a.title,
    slug: a.slug,
    publishedAt: a.publishedAt ? new Date(a.publishedAt).toISOString() : '',
    category: a.category as Article['category'],
    image: a.image ?? '',
    excerpt: a.excerpt ?? undefined,
    content: (a.content as PortableBlock[]) || [],
  }
}

export async function getArticles(): Promise<Article[]> {
  const rows = await db.select().from(articles).orderBy(desc(articles.publishedAt))
  return rows.map(mapArticle)
}

export async function getLatestArticles(limit = 3): Promise<Article[]> {
  const rows = await db.select().from(articles).orderBy(desc(articles.publishedAt)).limit(limit)
  return rows.map(mapArticle)
}

export async function getArticleBySlug(slug: string): Promise<Article | null> {
  const rows = await db.select().from(articles).where(eq(articles.slug, slug)).limit(1)
  if (!rows.length) return null
  return mapArticle(rows[0])
}

// ---------------------------------------------------------------------------
// Inkubator
// ---------------------------------------------------------------------------
export async function getIncubatorServices(): Promise<IncubatorService[]> {
  const rows = await db.select().from(incubatorServices).orderBy(asc(incubatorServices.sortOrder))
  return rows.map((r) => ({
    _id: String(r.id),
    title: r.title,
    slug: r.slug,
    description: r.description ?? '',
    iconName: r.iconName ?? '',
    order: r.sortOrder,
  }))
}

export async function getIncubatorServiceBySlug(slug: string): Promise<(IncubatorService & { adminPhone: string }) | null> {
  const row = await db.select().from(incubatorServices).where(eq(incubatorServices.slug, slug)).limit(1)
  if (!row.length) return null
  const settings = await getAppSettings()
  return {
    _id: String(row[0].id),
    title: row[0].title,
    slug: row[0].slug,
    description: row[0].description ?? '',
    iconName: row[0].iconName ?? '',
    order: row[0].sortOrder,
    adminPhone: settings.adminPhone || '+62895325586281',
  }
}

export async function getIncubatorSettings(): Promise<{ image: string; heroTitle: string; adminPhone: string }> {
  const settings = await getAppSettings()
  const heroRow = await db.select().from(incubatorSettings).limit(1)
  let image = heroRow[0]?.heroImage || ''
  if (!image) {
    const fallback = await db.select({ image: articles.image }).from(articles).where(eq(articles.title, 'Aset Visual Inkubator UMKM')).limit(1)
    image = fallback[0]?.image || ''
  }
  return {
    image,
    heroTitle: heroRow[0]?.heroTitle || '',
    adminPhone: settings.adminPhone || '+62895325586281',
  }
}

// ---------------------------------------------------------------------------
// App settings
// ---------------------------------------------------------------------------
export interface AppSettingsData {
  adminPhone: string | null
  adminPhone2: string | null
  adminPin: string | null
  siteName: string | null
  defaultShippingFee: number
  courierCommissionAmount: number
  kalurahanFeeAmount: number
  kalurahanItemFee: number
  defaultCourierFloatCash: number
  dailySettlementCutoffHour: number
  maxSettlementDelayHours: number
  financeLedgerStartedAt: string | null
  isMaintenance: boolean
  isOperatingHoursEnabled: boolean
  operatingOpenHour: number
  operatingCloseHour: number
  operatingClosedMessage: string | null
  isDistanceShippingEnabled: boolean
  shippingBaseKm: number
  shippingExtraFeePerKm: number
  shippingMaxFee: number
  shippingRoadFactor: number
  isSopAutoEnabled: boolean
  isAdminWaLogEnabled: boolean
  sopPendingCancelHours: number
  sopStuckWarningHours: number
  sopDeliveredCompleteHours: number
  sopProcessingCancelHours: number
  sopCourierTimeoutMinutes: number
  sopQrisTimeoutMinutes: number
  estimatedPrepMinutes: number
  estimatedDeliveryMinutes: number
  sopLastRunAt: string | null
  isQrisEnabled: boolean
  qrisMerchantName: string | null
  qrisNmid: string | null
  qrisStaticPayload: string | null
}

export async function getAppSettings(): Promise<AppSettingsData> {
  const rows = await withDbRetry(() => db.select().from(appSettings).limit(1))
  const s = rows[0]
  if (!s) {
    throw new Error('app_settings kosong — jalankan scripts/import-published.mjs')
  }
  return {
    adminPhone: s.adminPhone,
    adminPhone2: s.adminPhone2 ?? null,
    adminPin: s.adminPin,
    siteName: s.siteName,
    defaultShippingFee: Number(s.defaultShippingFee ?? 6000),
    courierCommissionAmount: Number(s.courierCommissionAmount ?? 4000),
    kalurahanFeeAmount: Number(s.kalurahanFeeAmount ?? 2000),
    kalurahanItemFee: Number(s.kalurahanItemFee ?? DEFAULT_KALURAHAN_ITEM_FEE),
    defaultCourierFloatCash: Number(s.defaultCourierFloatCash ?? 100000),
    dailySettlementCutoffHour: Number(s.dailySettlementCutoffHour ?? 16),
    maxSettlementDelayHours: Number(s.maxSettlementDelayHours ?? 48),
    financeLedgerStartedAt: s.financeLedgerStartedAt ? new Date(s.financeLedgerStartedAt).toISOString() : null,
    isMaintenance: b(s.isMaintenance),
    isOperatingHoursEnabled: b(s.isOperatingHoursEnabled),
    operatingOpenHour: Number(s.operatingOpenHour ?? 7),
    operatingCloseHour: Number(s.operatingCloseHour ?? 16),
    operatingClosedMessage: s.operatingClosedMessage,
    isDistanceShippingEnabled: b(s.isDistanceShippingEnabled),
    shippingBaseKm: Number(s.shippingBaseKm ?? 1.5),
    shippingExtraFeePerKm: Number(s.shippingExtraFeePerKm ?? 1500),
    shippingMaxFee: Number(s.shippingMaxFee ?? 20000),
    shippingRoadFactor: Number(s.shippingRoadFactor ?? 1.3),
    isSopAutoEnabled: b(s.isSopAutoEnabled),
    isAdminWaLogEnabled: b(s.isAdminWaLogEnabled),
    sopPendingCancelHours: Number(s.sopPendingCancelHours ?? 24),
    sopStuckWarningHours: Number(s.sopStuckWarningHours ?? 4),
    sopDeliveredCompleteHours: Number(s.sopDeliveredCompleteHours ?? 2),
    sopProcessingCancelHours: Number(s.sopProcessingCancelHours ?? 48),
    sopCourierTimeoutMinutes: Number(s.sopCourierTimeoutMinutes ?? 5),
    sopQrisTimeoutMinutes: Number(s.sopQrisTimeoutMinutes ?? 20),
    estimatedPrepMinutes: Number(s.estimatedPrepMinutes ?? 15),
    estimatedDeliveryMinutes: Number(s.estimatedDeliveryMinutes ?? 20),
    sopLastRunAt: s.sopLastRunAt ? new Date(s.sopLastRunAt).toISOString() : null,
    isQrisEnabled: b(s.isQrisEnabled),
    qrisMerchantName: s.qrisMerchantName,
    qrisNmid: s.qrisNmid,
    qrisStaticPayload: s.qrisStaticPayload,
  }
}

// ---------------------------------------------------------------------------
// Public vendor reviews
// ---------------------------------------------------------------------------
export interface PublicReview {
  _id: string
  reviewerName: string
  rating: number
  comment?: string
  _createdAt: string
}

export async function getVendorPublicReviews(vendorId: string | number): Promise<PublicReview[]> {
  const vendorIdNum = Number(vendorId)
  if (!Number.isFinite(vendorIdNum)) return []
  const rows = await db
    .select()
    .from(reviews)
    .where(and(eq(reviews.targetType, 'vendor'), eq(reviews.vendorId, vendorIdNum)))
    .orderBy(desc(reviews.createdAt))
    .limit(30)
  return rows.map((r) => ({
    _id: String(r.id),
    reviewerName: r.reviewerName,
    rating: r.rating,
    comment: r.comment ?? undefined,
    _createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : '',
  }))
}

// ---------------------------------------------------------------------------
// Riwayat pesanan pembeli (track list, read-only)
// ---------------------------------------------------------------------------
export interface BuyerOrderSummary {
  _id: string
  orderNumber: string
  orderCategory: string
  _createdAt: string
  totalAmount: number | null
  status: string
  paymentMethod: string
  paymentStatus: string
  courierOfferedAt: string | null
  hasSubmittedReview: boolean
  courier: { name: string; phone: string; vehicleInfo: string | null; plateNumber: string | null } | null
  items: Array<{ quantity: number; note: string | null; product: { name: string } | null }>
  serviceItem: { name: string } | null
}

export async function getBuyerOrdersByPhone(phoneVariants: string[]): Promise<BuyerOrderSummary[]> {
  if (phoneVariants.length === 0) return []
  const orderRows = await db
    .select({ o: orders, c: couriers, svc: services })
    .from(orders)
    .leftJoin(couriers, eq(orders.courierId, couriers.id))
    .leftJoin(services, eq(orders.serviceId, services.id))
    .where(inArray(orders.customerPhone, phoneVariants))
    .orderBy(desc(orders.createdAt))

  if (orderRows.length === 0) return []

  const itemRows = await db
    .select({
      orderId: orderItems.orderId,
      quantity: orderItems.quantity,
      note: orderItems.note,
      productNameSnapshot: orderItems.productNameSnapshot,
      productName: products.name,
    })
    .from(orderItems)
    .leftJoin(products, eq(orderItems.productId, products.id))
    .where(inArray(orderItems.orderId, orderRows.map((r) => r.o.id)))

  const itemsByOrder = new Map<number, BuyerOrderSummary['items']>()
  for (const it of itemRows) {
    const list = itemsByOrder.get(it.orderId) || []
    list.push({
      quantity: it.quantity,
      note: it.note,
      product: { name: it.productName || it.productNameSnapshot || '' },
    })
    itemsByOrder.set(it.orderId, list)
  }

  return orderRows.map((r) => ({
    _id: String(r.o.id),
    orderNumber: r.o.orderNumber,
    orderCategory: r.o.orderCategory,
    _createdAt: r.o.createdAt ? new Date(r.o.createdAt).toISOString() : '',
    totalAmount: n(r.o.totalAmount),
    status: r.o.status,
    paymentMethod: r.o.paymentMethod,
    paymentStatus: r.o.paymentStatus,
    courierOfferedAt: r.o.courierOfferedAt ? new Date(r.o.courierOfferedAt).toISOString() : null,
    hasSubmittedReview: b(r.o.hasSubmittedReview),
    courier:
      r.c && r.o.status !== 'cancelled'
        ? {
            name: r.c.name,
            phone: r.c.phone,
            vehicleInfo: r.c.vehicleInfo,
            plateNumber: r.c.plateNumber,
          }
        : null,
    items: itemsByOrder.get(r.o.id) || [],
    serviceItem: r.svc ? { name: r.svc.name } : null,
  }))
}

// ---------------------------------------------------------------------------
// Order frequency (untuk computeDynamicBestSellers)
// ---------------------------------------------------------------------------
export interface OrderFrequencyRow {
  items?: Array<{ quantity?: number; productId?: string | null } | null> | null
}

export async function getOrderProductFrequency(): Promise<OrderFrequencyRow[]> {
  return withDbRetry(async () => {
    const rows = await db
      .select({
        orderId: orders.id,
        quantity: orderItems.quantity,
        productId: orderItems.productId,
      })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .where(sql`orders.status != 'cancelled' AND orders.order_category != 'service'`)
    const byOrder = new Map<number, NonNullable<OrderFrequencyRow['items']>>()
    for (const r of rows) {
      const list = byOrder.get(r.orderId) || []
      list.push({ quantity: r.quantity, productId: r.productId != null ? String(r.productId) : null })
      byOrder.set(r.orderId, list)
    }
    return Array.from(byOrder.values()).map((items) => ({ items }))
  })
}

// ---------------------------------------------------------------------------
// Order untuk halaman lacak
// ---------------------------------------------------------------------------
export interface TrackOrderView {
  _id: string
  orderNumber: string
  orderCategory: string
  serviceDate: string | null
  customerName: string
  customerPhone: string
  status: string
  totalAmount: number
  refundAmount: number | null
  shippingFee: number | null
  shippingDistanceKm: number | null
  isDistanceBasedShipping: boolean
  paymentMethod: string
  paymentStatus: string
  qrisClaimedAt: string | null
  qrisClaimCount: number
  deliveryAddress: string
  courierOfferedAt: string | null
  autoResolutionReason: string | null
  cancellationReason: string | null
  refundRequestedAt: string | null
  refundedAt: string | null
  refundNote: string | null
  processingAt: string | null
  acceptedAt: string | null
  deliveringAt: string | null
  deliveredAt: string | null
  estimatedPrepMinutes: number | null
  estimatedDeliveryMinutes: number | null
  hasSubmittedReview: boolean
  _createdAt: string
  serviceNameSnapshot: string | null
  serviceItem: {
    name: string
    price: number | null
    priceType: string
    vendor: { _id: string; name: string; slug: string } | null
  } | null
  items: Array<{
    _key: string
    quantity: number
    price: number | null
    note: string | null
    productNameSnapshot: string | null
    vendorNameSnapshot: string | null
    product: {
      name: string
      image: string | null
      vendor: { _id: string; name: string; slug: string } | null
    } | null
  }>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  courier: any
}

export async function getOrderForTrack(orderNumber: string): Promise<TrackOrderView | null> {
  const rows = await db
    .select({ o: orders, c: couriers, svc: services, svcVendor: vendors })
    .from(orders)
    .leftJoin(couriers, eq(orders.courierId, couriers.id))
    .leftJoin(services, eq(orders.serviceId, services.id))
    .leftJoin(vendors, eq(services.vendorId, vendors.id))
    .where(eq(orders.orderNumber, orderNumber))
    .limit(1)
  if (!rows.length) return null
  const { o, c, svc, svcVendor } = rows[0]

  const items = await db
    .select({
      id: orderItems.id,
      quantity: orderItems.quantity,
      price: orderItems.price,
      note: orderItems.note,
      productNameSnapshot: orderItems.productNameSnapshot,
      vendorNameSnapshot: orderItems.vendorNameSnapshot,
      p: products,
      pVendor: vendors,
    })
    .from(orderItems)
    .leftJoin(products, eq(orderItems.productId, products.id))
    .leftJoin(vendors, eq(products.vendorId, vendors.id))
    .where(eq(orderItems.orderId, o.id))

  return {
    _id: String(o.id),
    orderNumber: o.orderNumber,
    orderCategory: o.orderCategory,
    serviceDate: o.serviceDate ? new Date(o.serviceDate).toISOString() : null,
    customerName: o.customerName,
    customerPhone: o.customerPhone,
    status: o.status,
    totalAmount: n(o.totalAmount) ?? 0,
    refundAmount: n(o.refundAmount),
    shippingFee: n(o.shippingFee),
    shippingDistanceKm: n(o.shippingDistanceKm),
    isDistanceBasedShipping: b(o.isDistanceBasedShipping),
    paymentMethod: o.paymentMethod,
    paymentStatus: o.paymentStatus,
    qrisClaimedAt: o.qrisClaimedAt ? new Date(o.qrisClaimedAt).toISOString() : null,
    qrisClaimCount: Number(o.qrisClaimCount ?? 0),
    deliveryAddress: o.deliveryAddress,
    courierOfferedAt: o.courierOfferedAt ? new Date(o.courierOfferedAt).toISOString() : null,
    autoResolutionReason: o.autoResolutionReason,
    cancellationReason: o.cancellationReason,
    refundRequestedAt: o.refundRequestedAt ? new Date(o.refundRequestedAt).toISOString() : null,
    refundedAt: o.refundedAt ? new Date(o.refundedAt).toISOString() : null,
    refundNote: o.refundNote,
    processingAt: o.processingAt ? new Date(o.processingAt).toISOString() : null,
    acceptedAt: o.acceptedAt ? new Date(o.acceptedAt).toISOString() : null,
    deliveringAt: o.deliveringAt ? new Date(o.deliveringAt).toISOString() : null,
    deliveredAt: o.deliveredAt ? new Date(o.deliveredAt).toISOString() : null,
    estimatedPrepMinutes: o.estimatedPrepMinutes,
    estimatedDeliveryMinutes: o.estimatedDeliveryMinutes,
    hasSubmittedReview: b(o.hasSubmittedReview),
    _createdAt: o.createdAt ? new Date(o.createdAt).toISOString() : '',
    serviceNameSnapshot: null,
    serviceItem: svc
      ? {
          name: svc.name,
          price: n(svc.price),
          priceType: svc.priceType,
          vendor: svcVendor ? { _id: String(svcVendor.id), name: svcVendor.name, slug: svcVendor.slug } : null,
        }
      : null,
    items: items.map((it) => ({
      _key: String(it.id),
      quantity: it.quantity,
      price: n(it.price),
      note: it.note,
      productNameSnapshot: it.productNameSnapshot,
      vendorNameSnapshot: it.vendorNameSnapshot,
      product: it.p
        ? {
            name: it.p.name,
            image: it.p.image,
            vendor: it.pVendor ? { _id: String(it.pVendor.id), name: it.pVendor.name, slug: it.pVendor.slug } : null,
          }
        : null,
    })),
    courier: c
      ? {
          _id: String(c.id),
          name: c.name,
          phone: c.phone,
          vehicleInfo: c.vehicleInfo,
          plateNumber: c.plateNumber,
          ratingAvg: n(c.ratingAvg),
          ratingCount: c.ratingCount,
          photoUrl: c.photo,
        }
      : null,
  }
}