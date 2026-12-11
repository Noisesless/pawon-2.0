/**
 * Import published.ndjson (export Sanity) ke MySQL/MariaDB + aset ke public/uploads.
 * Jalankan: node scripts/import-published.mjs
 * Env: DATABASE_URL atau DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME
 */
import fs from 'node:fs'
import path from 'node:path'
import mysql from 'mysql2/promise'

const ROOT = process.cwd()
const UPLOAD_DIR = path.join(ROOT, 'public', 'uploads')
const ASSETS_DIR = path.join(ROOT, 'assets')

const conn = await mysql.createConnection(
  process.env.DATABASE_URL || {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'pawon',
    multipleStatements: true,
    charset: 'utf8mb4',
  }
)

// --- 0. Reset agar import idempoten ---
const tables = ['vendors', 'categories', 'products', 'product_categories', 'services', 'service_categories', 'couriers', 'customers', 'orders', 'order_items', 'reviews', 'courier_settlements', 'banners', 'articles', 'incubator_services', 'incubator_settings', 'app_settings']
for (const t of tables) await conn.query(`TRUNCATE TABLE \`${t}\``)

// --- 1. Salin aset ke public/uploads ---
fs.mkdirSync(UPLOAD_DIR, { recursive: true })
const assetFileByName = new Map() // "image-xxx-720x720-jpg" -> "/uploads/xxx.jpg"
for (const file of fs.readdirSync(ASSETS_DIR)) {
  const base = file.replace(/\.[^.]+$/, '')
  fs.copyFileSync(path.join(ASSETS_DIR, file), path.join(UPLOAD_DIR, file))
  assetFileByName.set(base, `/uploads/${file}`)
}
console.log(`Aset disalin: ${assetFileByName.size} file ke public/uploads`)

function img(docField) {
  const ref = docField?.asset?._ref || docField?._ref
  if (!ref) return null
  return assetFileByName.get(ref) || null
}

// Rewrite blok gambar di Portable Text: asset ref Sanity -> path /uploads lokal
function rewriteContentImages(content) {
  if (!Array.isArray(content)) return content
  return content.map((block) => {
    if (block && block._type === 'image' && block.asset) {
      const url = assetFileByName.get(block.asset._ref)
      return url ? { ...block, url } : block
    }
    return block
  })
}

// --- 2. Baca dokumen ---
const docs = fs
  .readFileSync(path.join(ROOT, 'published.ndjson'), 'utf8')
  .trim()
  .split('\n')
  .map((l) => JSON.parse(l))
  .filter((d) => d._type && !d._type.startsWith('drafts.') && !d._id?.startsWith('drafts.'))

const byType = (t) => docs.filter((d) => d._type === t)
const map = { vendor: new Map(), category: new Map(), product: new Map(), service: new Map(), courier: new Map(), customer: new Map(), order: new Map() }

const slugOf = (d) =>
  d.slug?.current ||
  (d.title || d.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') ||
  null
const dt = (v) => (v ? new Date(v) : null)
const num = (v) => (v === undefined || v === null || v === '' ? null : Number(v))

// --- 3. Vendors ---
for (const v of byType('vendor')) {
  const [r] = await conn.execute(
    `INSERT INTO vendors (legacy_id,name,slug,phone,pin,address,description,logo,business_type,is_open,closing_message,is_verified,latitude,longitude,rating_avg,rating_count,created_at,updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [v._id, v.name, slugOf(v), v.phone || '', v.pin || null, v.address || null, v.description || null, img(v.logo), v.businessType || 'product', v.isOpen !== false, v.closingMessage || null, !!v.isVerified, num(v.latitude), num(v.longitude), num(v.ratingAvg) ?? 0, num(v.ratingCount) ?? 0, dt(v._createdAt), dt(v._updatedAt)]
  )
  map.vendor.set(v._id, r.insertId)
}
console.log(`vendors: ${map.vendor.size}`)

// --- 4. Categories ---
for (const c of byType('category')) {
  const [r] = await conn.execute(
    `INSERT INTO categories (legacy_id,name,slug,description,target_type,image) VALUES (?,?,?,?,?,?)`,
    [c._id, c.name, slugOf(c), c.description || null, c.targetType || 'product', img(c.image)]
  )
  map.category.set(c._id, r.insertId)
}
console.log(`categories: ${map.category.size}`)

// --- 5. Products ---
for (const p of byType('product')) {
  const vendorId = map.vendor.get(p.vendor?._ref)
  if (!vendorId) {
    console.warn(`[SKIP] product ${p.name}: vendor tidak ditemukan`)
    continue
  }
  const [r] = await conn.execute(
    `INSERT INTO products (legacy_id,name,slug,vendor_id,price,image,description,stock,is_best_seller,is_promo,promo_discount,created_at,updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [p._id, p.name, slugOf(p), vendorId, num(p.price) ?? 0, img(p.image), p.description || null, num(p.stock) ?? 0, !!p.isBestSeller, !!p.isPromo, num(p.promoDiscount), dt(p._createdAt), dt(p._updatedAt)]
  )
  map.product.set(p._id, r.insertId)
  for (const catRef of p.categories || []) {
    const catId = map.category.get(catRef._ref)
    if (catId) await conn.execute('INSERT IGNORE INTO product_categories (product_id,category_id) VALUES (?,?)', [r.insertId, catId])
  }
}
console.log(`products: ${map.product.size}`)

// --- 6. Services ---
for (const s of byType('service')) {
  const vendorId = map.vendor.get(s.vendor?._ref)
  if (!vendorId) {
    console.warn(`[SKIP] service ${s.name}: vendor tidak ditemukan`)
    continue
  }
  const [r] = await conn.execute(
    `INSERT INTO services (legacy_id,name,slug,vendor_id,price,price_type,image,description,is_best_seller,is_promo,promo_discount,created_at,updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [s._id, s.name, slugOf(s), vendorId, num(s.price) ?? 0, s.priceType || 'starting_from', img(s.image), s.description || null, !!s.isBestSeller, !!s.isPromo, num(s.promoDiscount), dt(s._createdAt), dt(s._updatedAt)]
  )
  map.service.set(s._id, r.insertId)
  for (const catRef of s.categories || []) {
    const catId = map.category.get(catRef._ref)
    if (catId) await conn.execute('INSERT IGNORE INTO service_categories (service_id,category_id) VALUES (?,?)', [r.insertId, catId])
  }
}
console.log(`services: ${map.service.size}`)

// --- 7. Couriers ---
for (const c of byType('courier')) {
  const [r] = await conn.execute(
    `INSERT INTO couriers (legacy_id,name,phone,address,dusun,latitude,longitude,photo,vehicle_info,plate_number,pin,is_active,status_message,status,last_assigned_at,custom_float_cash,is_settlement_blocked,settlement_blocked_reason,last_settled_at,rating_avg,rating_count,created_at,updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [c._id, c.name, c.phone || '', c.address || null, c.dusun || null, num(c.latitude), num(c.longitude), img(c.photo), c.vehicleInfo || null, c.plateNumber || null, c.pin || null, c.isActive !== false, c.statusMessage || null, c.status || 'active', dt(c.lastAssignedAt), num(c.customFloatCash), !!c.isSettlementBlocked, c.settlementBlockedReason || null, dt(c.lastSettledAt), num(c.ratingAvg) ?? 0, num(c.ratingCount) ?? 0, dt(c._createdAt), dt(c._updatedAt)]
  )
  map.courier.set(c._id, r.insertId)
}
console.log(`couriers: ${map.courier.size}`)

// --- 8. Customers ---
for (const cu of byType('customer')) {
  const [r] = await conn.execute(
    `INSERT INTO customers (legacy_id,name,phone,address,pin,is_verified,successful_orders,failed_orders,created_at,updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [cu._id, cu.name, cu.phone || '', cu.address || null, cu.pin || '123456', !!cu.isVerified, num(cu.successfulOrders) ?? 0, num(cu.failedOrders) ?? 0, dt(cu._createdAt), dt(cu._updatedAt)]
  )
  map.customer.set(cu._id, r.insertId)
}
console.log(`customers: ${map.customer.size}`)

// --- 9. Orders + items ---
for (const o of byType('order')) {
  const rejected = (o.rejectedCourierIds || []).map((id) => map.courier.get(id)).filter(Boolean)
  const [r] = await conn.execute(
    `INSERT INTO orders (legacy_id,order_number,customer_id,customer_name,customer_phone,delivery_address,order_category,service_id,service_date,total_amount,shipping_fee,payment_method,payment_status,status,courier_id,courier_notes,auto_resolution_reason,courier_offered_at,rejected_courier_ids,product_subtotal,courier_commission_amount,kalurahan_fee_amount,completed_at,exceeded_float_cash,settlement_id,processing_at,accepted_at,delivering_at,delivered_at,estimated_prep_minutes,estimated_delivery_minutes,has_submitted_review,shipping_distance_km,is_distance_based_shipping,destination_lat,destination_lng,cancellation_reason,refund_requested_at,refunded_at,refund_note,created_at,updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      o._id, o.orderNumber, map.customer.get(o.customer?._ref) || null, o.customerName, o.customerPhone, o.deliveryAddress, o.orderCategory || 'product',
      map.service.get(o.serviceItem?._ref) || null, dt(o.serviceDate), num(o.totalAmount), num(o.shippingFee), o.paymentMethod || 'cod', o.paymentStatus || 'unpaid', o.status || 'pending',
      map.courier.get(o.courier?._ref) || null, o.courierNotes || null, o.autoResolutionReason || null, dt(o.courierOfferedAt), rejected.length ? JSON.stringify(rejected) : null,
      num(o.productSubtotal), num(o.courierCommissionAmount), num(o.kalurahanFeeAmount), dt(o.completedAt), !!o.exceededFloatCash, o.settlementId || null,
      dt(o.processingAt), dt(o.acceptedAt), dt(o.deliveringAt), dt(o.deliveredAt), num(o.estimatedPrepMinutes), num(o.estimatedDeliveryMinutes), !!o.hasSubmittedReview,
      num(o.shippingDistanceKm), !!o.isDistanceBasedShipping, num(o.destinationCoords?.lat), num(o.destinationCoords?.lng),
      o.cancellationReason || null, dt(o.refundRequestedAt), dt(o.refundedAt), o.refundNote || null, dt(o._createdAt), dt(o._updatedAt),
    ]
  )
  map.order.set(o._id, r.insertId)
  for (const item of o.items || []) {
    await conn.execute(
      `INSERT INTO order_items (order_id,product_id,quantity,price,note,product_name_snapshot,vendor_name_snapshot) VALUES (?,?,?,?,?,?,?)`,
      [r.insertId, map.product.get(item.product?._ref) || null, num(item.quantity) ?? 1, num(item.price), item.note || null, item.productNameSnapshot || null, item.vendorNameSnapshot || null]
    )
  }
}
console.log(`orders: ${map.order.size}`)

// --- 10. Reviews ---
let reviewCount = 0
for (const rv of byType('review')) {
  await conn.execute(
    `INSERT INTO reviews (legacy_id,order_id,order_number,target_type,vendor_id,courier_id,reviewer_name,reviewer_phone,rating,comment,created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    [rv._id, map.order.get(rv.order?._ref) || null, rv.orderNumber, rv.targetType, map.vendor.get(rv.vendor?._ref) || null, map.courier.get(rv.courier?._ref) || null, rv.reviewerName, rv.reviewerPhone || null, num(rv.rating) ?? 5, rv.comment || null, dt(rv._createdAt)]
  )
  reviewCount++
}
console.log(`reviews: ${reviewCount}`)

// --- 11. Courier settlements ---
let settlementCount = 0
for (const st of byType('courierSettlement')) {
  await conn.execute(
    `INSERT INTO courier_settlements (legacy_id,period_key,courier_id,courier_name,courier_phone,cutoff_at,due_at,opening_float_cash,order_count,order_numbers,cod_order_total,qris_order_total,seller_cash_paid,courier_commission_total,kalurahan_fee_total,ending_cash_in_hand,kurir_out_of_pocket,net_continue_next_day,net_full_close,settlement_mode,status,warning24_sent_at,blocked48_sent_at,settled_at,settled_amount,notes,created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [st._id, st.periodKey, map.courier.get(st.courier?._ref) || null, st.courierName || null, st.courierPhone || null, dt(st.cutoffAt), dt(st.dueAt), num(st.openingFloatCash), num(st.orderCount) ?? 0, st.orderNumbers ? JSON.stringify(st.orderNumbers) : null, num(st.codOrderTotal), num(st.qrisOrderTotal), num(st.sellerCashPaid), num(st.courierCommissionTotal), num(st.kalurahanFeeTotal), num(st.endingCashInHand), num(st.kurirOutOfPocket), num(st.netContinueNextDay), num(st.netFullClose), st.settlementMode || null, st.status || 'waiting_settlement', dt(st.warning24SentAt), dt(st.blocked48SentAt), dt(st.settledAt), num(st.settledAmount), st.notes || null, dt(st._createdAt)]
  )
  settlementCount++
}
console.log(`courier_settlements: ${settlementCount}`)

// --- 12. Banners ---
let bannerCount = 0
for (const b of byType('banner')) {
  await conn.execute(
    `INSERT INTO banners (legacy_id,title,image_desktop,image_mobile,link,is_active,created_at) VALUES (?,?,?,?,?,?,?)`,
    [b._id, b.title, img(b.imageDesktop), img(b.imageMobile), b.link || null, b.isActive !== false, dt(b._createdAt)]
  )
  bannerCount++
}
console.log(`banners: ${bannerCount}`)

// --- 13. Articles ---
let articleCount = 0
for (const a of byType('article')) {
  await conn.execute(
    `INSERT INTO articles (legacy_id,title,slug,published_at,category,image,excerpt,content,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [a._id, a.title, slugOf(a), dt(a.publishedAt), a.category || 'pengumuman', img(a.image), a.excerpt || null, a.content ? JSON.stringify(rewriteContentImages(a.content)) : null, dt(a._createdAt), dt(a._updatedAt)]
  )
  articleCount++
}
console.log(`articles: ${articleCount}`)

// --- 14. Incubator ---
let incubatorCount = 0
for (const is of byType('incubatorService')) {
  await conn.execute(
    `INSERT INTO incubator_services (legacy_id,title,slug,description,icon_name,sort_order) VALUES (?,?,?,?,?,?)`,
    [is._id, is.title || is.name, slugOf(is), is.description || null, is.iconName || null, num(is.order) ?? 0]
  )
  incubatorCount++
}
for (const is of byType('incubatorSettings')) {
  await conn.execute(`INSERT INTO incubator_settings (id,hero_image,hero_title) VALUES (1,?,?) ON DUPLICATE KEY UPDATE hero_image=VALUES(hero_image), hero_title=VALUES(hero_title)`, [img(is.heroImage), is.heroTitle || null])
}
console.log(`incubator_services: ${incubatorCount}`)

// --- 15. App settings ---
for (const s of byType('appSettings')) {
  await conn.execute(
    `INSERT INTO app_settings (id,admin_phone,admin_pin,site_name,default_shipping_fee,courier_commission_amount,kalurahan_fee_amount,default_courier_float_cash,daily_settlement_cutoff_hour,max_settlement_delay_hours,finance_ledger_started_at,is_maintenance,is_operating_hours_enabled,operating_open_hour,operating_close_hour,operating_closed_message,is_distance_shipping_enabled,shipping_base_km,shipping_extra_fee_per_km,shipping_max_fee,is_sop_auto_enabled,sop_pending_cancel_hours,sop_stuck_warning_hours,sop_delivered_complete_hours,sop_processing_cancel_hours,sop_courier_timeout_minutes,sop_qris_timeout_minutes,estimated_prep_minutes,estimated_delivery_minutes,sop_last_run_at,is_qris_enabled,qris_merchant_name,qris_nmid,qris_static_payload)
     VALUES (1,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE admin_phone=VALUES(admin_phone), admin_pin=VALUES(admin_pin), site_name=VALUES(site_name), default_shipping_fee=VALUES(default_shipping_fee), courier_commission_amount=VALUES(courier_commission_amount), kalurahan_fee_amount=VALUES(kalurahan_fee_amount), default_courier_float_cash=VALUES(default_courier_float_cash), daily_settlement_cutoff_hour=VALUES(daily_settlement_cutoff_hour), max_settlement_delay_hours=VALUES(max_settlement_delay_hours), finance_ledger_started_at=VALUES(finance_ledger_started_at), is_maintenance=VALUES(is_maintenance), is_operating_hours_enabled=VALUES(is_operating_hours_enabled), operating_open_hour=VALUES(operating_open_hour), operating_close_hour=VALUES(operating_close_hour), operating_closed_message=VALUES(operating_closed_message), is_distance_shipping_enabled=VALUES(is_distance_shipping_enabled), shipping_base_km=VALUES(shipping_base_km), shipping_extra_fee_per_km=VALUES(shipping_extra_fee_per_km), shipping_max_fee=VALUES(shipping_max_fee), is_sop_auto_enabled=VALUES(is_sop_auto_enabled), sop_pending_cancel_hours=VALUES(sop_pending_cancel_hours), sop_stuck_warning_hours=VALUES(sop_stuck_warning_hours), sop_delivered_complete_hours=VALUES(sop_delivered_complete_hours), sop_processing_cancel_hours=VALUES(sop_processing_cancel_hours), sop_courier_timeout_minutes=VALUES(sop_courier_timeout_minutes), sop_qris_timeout_minutes=VALUES(sop_qris_timeout_minutes), estimated_prep_minutes=VALUES(estimated_prep_minutes), estimated_delivery_minutes=VALUES(estimated_delivery_minutes), sop_last_run_at=VALUES(sop_last_run_at), is_qris_enabled=VALUES(is_qris_enabled), qris_merchant_name=VALUES(qris_merchant_name), qris_nmid=VALUES(qris_nmid), qris_static_payload=VALUES(qris_static_payload)`,
    [
      s.adminPhone || null, s.adminPin || null, s.siteName || 'PAWON PONDOKREJO', num(s.defaultShippingFee), num(s.courierCommissionAmount), num(s.kalurahanFeeAmount), num(s.defaultCourierFloatCash), num(s.dailySettlementCutoffHour), num(s.maxSettlementDelayHours), dt(s.financeLedgerStartedAt), !!s.isMaintenance, !!s.isOperatingHoursEnabled, num(s.operatingOpenHour), num(s.operatingCloseHour), s.operatingClosedMessage || null, !!s.isDistanceShippingEnabled, num(s.shippingBaseKm), num(s.shippingExtraFeePerKm), num(s.shippingMaxFee), !!s.isSopAutoEnabled, num(s.sopPendingCancelHours), num(s.sopStuckWarningHours), num(s.sopDeliveredCompleteHours), num(s.sopProcessingCancelHours), num(s.sopCourierTimeoutMinutes), num(s.sopQrisTimeoutMinutes), num(s.estimatedPrepMinutes), num(s.estimatedDeliveryMinutes), dt(s.sopLastRunAt), !!s.isQrisEnabled, s.qrisMerchantName || null, s.qrisNmid || null, s.qrisStaticPayload || null,
    ]
  )
}
console.log('app_settings: 1')

// --- Ringkasan aset yang tidak terpakai / hilang ---
console.log('Selesai. Cek warning di atas bila ada referensi yang tidak ditemukan.')
await conn.end()