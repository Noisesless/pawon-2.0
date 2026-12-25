import {
  mysqlTable,
  int,
  varchar,
  text,
  decimal,
  boolean,
  datetime,
  json,
  index,
  uniqueIndex,
  primaryKey,
} from 'drizzle-orm/mysql-core'

// ---------------------------------------------------------------------------
// Vendors (UMKM)
// ---------------------------------------------------------------------------
export const vendors = mysqlTable(
  'vendors',
  {
    id: int('id').autoincrement().primaryKey(),
    legacyId: varchar('legacy_id', { length: 64 }),
    name: varchar('name', { length: 191 }).notNull(),
    slug: varchar('slug', { length: 191 }).notNull(),
    phone: varchar('phone', { length: 32 }).notNull(),
    pin: varchar('pin', { length: 16 }),
    address: varchar('address', { length: 255 }),
    dusun: varchar('dusun', { length: 64 }),
    description: text('description'),
    logo: varchar('logo', { length: 255 }),
    businessType: varchar('business_type', { length: 16 }).notNull().default('product'),
    isOpen: boolean('is_open').notNull().default(true),
    closingMessage: varchar('closing_message', { length: 255 }),
    isVerified: boolean('is_verified').notNull().default(false),
    latitude: decimal('latitude', { precision: 10, scale: 6 }),
    longitude: decimal('longitude', { precision: 10, scale: 6 }),
    ratingAvg: decimal('rating_avg', { precision: 3, scale: 2 }).notNull().default('0'),
    ratingCount: int('rating_count').notNull().default(0),
    createdAt: datetime('created_at'),
    updatedAt: datetime('updated_at'),
  },
  (t) => [uniqueIndex('vendors_slug_idx').on(t.slug), index('vendors_legacy_idx').on(t.legacyId)]
)

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------
export const categories = mysqlTable(
  'categories',
  {
    id: int('id').autoincrement().primaryKey(),
    legacyId: varchar('legacy_id', { length: 64 }),
    name: varchar('name', { length: 191 }).notNull(),
    slug: varchar('slug', { length: 191 }).notNull(),
    description: text('description'),
    targetType: varchar('target_type', { length: 16 }).notNull().default('product'),
    image: varchar('image', { length: 255 }),
  },
  (t) => [uniqueIndex('categories_slug_idx').on(t.slug), index('categories_legacy_idx').on(t.legacyId)]
)

// ---------------------------------------------------------------------------
// Products
// ---------------------------------------------------------------------------
export const products = mysqlTable(
  'products',
  {
    id: int('id').autoincrement().primaryKey(),
    legacyId: varchar('legacy_id', { length: 64 }),
    name: varchar('name', { length: 191 }).notNull(),
    slug: varchar('slug', { length: 191 }).notNull(),
    vendorId: int('vendor_id').notNull(),
    price: decimal('price', { precision: 12, scale: 2 }).notNull(),
    image: varchar('image', { length: 255 }),
    description: text('description'),
    stock: int('stock').notNull().default(0),
    isBestSeller: boolean('is_best_seller').notNull().default(false),
    isPromo: boolean('is_promo').notNull().default(false),
    promoDiscount: int('promo_discount'),
    createdAt: datetime('created_at'),
    updatedAt: datetime('updated_at'),
  },
  (t) => [
    uniqueIndex('products_slug_idx').on(t.slug),
    index('products_vendor_idx').on(t.vendorId),
    index('products_legacy_idx').on(t.legacyId),
  ]
)

export const productCategories = mysqlTable(
  'product_categories',
  {
    productId: int('product_id').notNull(),
    categoryId: int('category_id').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.productId, t.categoryId] }),
    index('pc_category_idx').on(t.categoryId),
  ]
)

// ---------------------------------------------------------------------------
// Services
// ---------------------------------------------------------------------------
export const services = mysqlTable(
  'services',
  {
    id: int('id').autoincrement().primaryKey(),
    legacyId: varchar('legacy_id', { length: 64 }),
    name: varchar('name', { length: 191 }).notNull(),
    slug: varchar('slug', { length: 191 }).notNull(),
    vendorId: int('vendor_id').notNull(),
    price: decimal('price', { precision: 12, scale: 2 }).notNull(),
    priceType: varchar('price_type', { length: 16 }).notNull().default('starting_from'),
    image: varchar('image', { length: 255 }),
    description: text('description'),
    isBestSeller: boolean('is_best_seller').notNull().default(false),
    isPromo: boolean('is_promo').notNull().default(false),
    promoDiscount: int('promo_discount'),
    createdAt: datetime('created_at'),
    updatedAt: datetime('updated_at'),
  },
  (t) => [
    uniqueIndex('services_slug_idx').on(t.slug),
    index('services_vendor_idx').on(t.vendorId),
    index('services_legacy_idx').on(t.legacyId),
  ]
)

export const serviceCategories = mysqlTable(
  'service_categories',
  {
    serviceId: int('service_id').notNull(),
    categoryId: int('category_id').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.serviceId, t.categoryId] }),
    index('sc_category_idx').on(t.categoryId),
  ]
)

// ---------------------------------------------------------------------------
// Couriers
// ---------------------------------------------------------------------------
export const couriers = mysqlTable(
  'couriers',
  {
    id: int('id').autoincrement().primaryKey(),
    legacyId: varchar('legacy_id', { length: 64 }),
    name: varchar('name', { length: 191 }).notNull(),
    phone: varchar('phone', { length: 32 }).notNull(),
    address: varchar('address', { length: 255 }),
    dusun: varchar('dusun', { length: 64 }),
    latitude: decimal('latitude', { precision: 10, scale: 6 }),
    longitude: decimal('longitude', { precision: 10, scale: 6 }),
    photo: varchar('photo', { length: 255 }),
    vehicleInfo: varchar('vehicle_info', { length: 191 }),
    plateNumber: varchar('plate_number', { length: 32 }),
    pin: varchar('pin', { length: 16 }),
    isActive: boolean('is_active').notNull().default(true),
    statusMessage: varchar('status_message', { length: 255 }),
    status: varchar('status', { length: 16 }).notNull().default('active'),
    lastAssignedAt: datetime('last_assigned_at'),
    customFloatCash: decimal('custom_float_cash', { precision: 12, scale: 2 }),
    isSettlementBlocked: boolean('is_settlement_blocked').notNull().default(false),
    settlementBlockedReason: varchar('settlement_blocked_reason', { length: 255 }),
    lastSettledAt: datetime('last_settled_at'),
    ratingAvg: decimal('rating_avg', { precision: 3, scale: 2 }).notNull().default('0'),
    ratingCount: int('rating_count').notNull().default(0),
    createdAt: datetime('created_at'),
    updatedAt: datetime('updated_at'),
  },
  (t) => [index('couriers_legacy_idx').on(t.legacyId)]
)

// ---------------------------------------------------------------------------
// Customers
// ---------------------------------------------------------------------------
export const customers = mysqlTable(
  'customers',
  {
    id: int('id').autoincrement().primaryKey(),
    legacyId: varchar('legacy_id', { length: 64 }),
    name: varchar('name', { length: 191 }).notNull(),
    phone: varchar('phone', { length: 32 }).notNull(),
    address: text('address'),
    pin: varchar('pin', { length: 16 }).notNull().default('123456'),
    isVerified: boolean('is_verified').notNull().default(false),
    successfulOrders: int('successful_orders').notNull().default(0),
    failedOrders: int('failed_orders').notNull().default(0),
    createdAt: datetime('created_at'),
    updatedAt: datetime('updated_at'),
  },
  (t) => [index('customers_legacy_idx').on(t.legacyId), index('customers_phone_idx').on(t.phone)]
)

// ---------------------------------------------------------------------------
// Orders + order items
// ---------------------------------------------------------------------------
export const orders = mysqlTable(
  'orders',
  {
    id: int('id').autoincrement().primaryKey(),
    legacyId: varchar('legacy_id', { length: 64 }),
    orderNumber: varchar('order_number', { length: 32 }).notNull(),
    customerId: int('customer_id'),
    customerName: varchar('customer_name', { length: 191 }).notNull(),
    customerPhone: varchar('customer_phone', { length: 32 }).notNull(),
    deliveryAddress: text('delivery_address').notNull(),
    orderCategory: varchar('order_category', { length: 16 }).notNull().default('product'),
    serviceId: int('service_id'),
    serviceDate: datetime('service_date'),
    totalAmount: decimal('total_amount', { precision: 12, scale: 2 }),
    shippingFee: decimal('shipping_fee', { precision: 12, scale: 2 }),
    paymentMethod: varchar('payment_method', { length: 16 }).notNull().default('cod'),
    paymentStatus: varchar('payment_status', { length: 16 }).notNull().default('unpaid'),
    status: varchar('status', { length: 16 }).notNull().default('pending'),
    courierId: int('courier_id'),
    courierNotes: text('courier_notes'),
    autoResolutionReason: varchar('auto_resolution_reason', { length: 255 }),
    courierOfferedAt: datetime('courier_offered_at'),
    rejectedCourierIds: json('rejected_courier_ids'),
    productSubtotal: decimal('product_subtotal', { precision: 12, scale: 2 }),
    courierCommissionAmount: decimal('courier_commission_amount', { precision: 12, scale: 2 }),
    kalurahanFeeAmount: decimal('kalurahan_fee_amount', { precision: 12, scale: 2 }),
    completedAt: datetime('completed_at'),
    exceededFloatCash: boolean('exceeded_float_cash').notNull().default(false),
    settlementId: varchar('settlement_id', { length: 64 }),
    processingAt: datetime('processing_at'),
    acceptedAt: datetime('accepted_at'),
    deliveringAt: datetime('delivering_at'),
    deliveredAt: datetime('delivered_at'),
    estimatedPrepMinutes: int('estimated_prep_minutes'),
    estimatedDeliveryMinutes: int('estimated_delivery_minutes'),
    hasSubmittedReview: boolean('has_submitted_review').notNull().default(false),
    shippingDistanceKm: decimal('shipping_distance_km', { precision: 8, scale: 3 }),
    isDistanceBasedShipping: boolean('is_distance_based_shipping').notNull().default(false),
    destinationLat: decimal('destination_lat', { precision: 10, scale: 6 }),
    destinationLng: decimal('destination_lng', { precision: 10, scale: 6 }),
    destinationDusun: varchar('destination_dusun', { length: 64 }),
    cancellationReason: text('cancellation_reason'),
    courierNameSnapshot: varchar('courier_name_snapshot', { length: 191 }),
    serviceNameSnapshot: varchar('service_name_snapshot', { length: 191 }),
    vendorNameSnapshot: varchar('vendor_name_snapshot', { length: 191 }),
    refundRequestedAt: datetime('refund_requested_at'),
    refundedAt: datetime('refunded_at'),
    refundNote: text('refund_note'),
    /** Nominal refund proporsional saat penjual membatalkan sebagian item. */
    refundAmount: decimal('refund_amount', { precision: 12, scale: 2 }),
    /** Waktu terakhir pembeli menekan konfirmasi "Saya Sudah Transfer QRIS". */
    qrisClaimedAt: datetime('qris_claimed_at'),
    /** Jumlah klaim/pengingat QRIS darurat oleh pembeli (maks 3). */
    qrisClaimCount: int('qris_claim_count').notNull().default(0),
    /** Penanda pengingat otomatis 1x menit ke-10 sudah dikirim. */
    qrisReminder10SentAt: datetime('qris_reminder_10_sent_at'),
    createdAt: datetime('created_at'),
    updatedAt: datetime('updated_at'),
  },
  (t) => [
    uniqueIndex('orders_number_idx').on(t.orderNumber),
    index('orders_customer_idx').on(t.customerId),
    index('orders_courier_idx').on(t.courierId),
    index('orders_status_idx').on(t.status),
    index('orders_legacy_idx').on(t.legacyId),
  ]
)

export const orderItems = mysqlTable(
  'order_items',
  {
    id: int('id').autoincrement().primaryKey(),
    orderId: int('order_id').notNull(),
    productId: int('product_id'),
    quantity: int('quantity').notNull().default(1),
    price: decimal('price', { precision: 12, scale: 2 }),
    sellerPrice: decimal('seller_price', { precision: 12, scale: 2 }),
    note: varchar('note', { length: 255 }),
    productNameSnapshot: varchar('product_name_snapshot', { length: 191 }),
    vendorNameSnapshot: varchar('vendor_name_snapshot', { length: 191 }),
    /** Asal item — dasar pengelompokan pembatalan sebagian per toko. */
    vendorId: int('vendor_id'),
    cancelledAt: datetime('cancelled_at'),
    cancelledBy: varchar('cancelled_by', { length: 32 }),
    cancelReason: varchar('cancel_reason', { length: 255 }),
    /** Ditandai penjual: barang toko ini siap diambil kurir. */
    vendorReadyAt: datetime('vendor_ready_at'),
    /** Ditandai kurir saat mengambil barang: batas tutup pembatalan penjual. */
    pickedUpAt: datetime('picked_up_at'),
  },
  (t) => [
    index('order_items_order_idx').on(t.orderId),
    index('order_items_product_idx').on(t.productId),
    index('order_items_vendor_idx').on(t.vendorId),
  ]
)

// ---------------------------------------------------------------------------
// Reviews
// ---------------------------------------------------------------------------
export const reviews = mysqlTable(
  'reviews',
  {
    id: int('id').autoincrement().primaryKey(),
    legacyId: varchar('legacy_id', { length: 64 }),
    orderId: int('order_id'),
    orderNumber: varchar('order_number', { length: 32 }).notNull(),
    targetType: varchar('target_type', { length: 16 }).notNull(),
    vendorId: int('vendor_id'),
    courierId: int('courier_id'),
    reviewerName: varchar('reviewer_name', { length: 191 }).notNull(),
    reviewerPhone: varchar('reviewer_phone', { length: 32 }),
    rating: int('rating').notNull(),
    comment: text('comment'),
    createdAt: datetime('created_at'),
  },
  (t) => [index('reviews_order_idx').on(t.orderId), index('reviews_vendor_idx').on(t.vendorId), index('reviews_courier_idx').on(t.courierId)]
)

// ---------------------------------------------------------------------------
// Courier settlements
// ---------------------------------------------------------------------------
export const courierSettlements = mysqlTable(
  'courier_settlements',
  {
    id: int('id').autoincrement().primaryKey(),
    legacyId: varchar('legacy_id', { length: 64 }),
    periodKey: varchar('period_key', { length: 32 }).notNull(),
    courierId: int('courier_id'),
    courierName: varchar('courier_name', { length: 191 }),
    courierPhone: varchar('courier_phone', { length: 32 }),
    cutoffAt: datetime('cutoff_at'),
    dueAt: datetime('due_at'),
    openingFloatCash: decimal('opening_float_cash', { precision: 12, scale: 2 }),
    orderCount: int('order_count').notNull().default(0),
    orderNumbers: json('order_numbers'),
    codOrderTotal: decimal('cod_order_total', { precision: 12, scale: 2 }),
    qrisOrderTotal: decimal('qris_order_total', { precision: 12, scale: 2 }),
    sellerCashPaid: decimal('seller_cash_paid', { precision: 12, scale: 2 }),
    courierCommissionTotal: decimal('courier_commission_total', { precision: 12, scale: 2 }),
    kalurahanFeeTotal: decimal('kalurahan_fee_total', { precision: 12, scale: 2 }),
    endingCashInHand: decimal('ending_cash_in_hand', { precision: 12, scale: 2 }),
    kurirOutOfPocket: decimal('kurir_out_of_pocket', { precision: 12, scale: 2 }),
    netContinueNextDay: decimal('net_continue_next_day', { precision: 12, scale: 2 }),
    netFullClose: decimal('net_full_close', { precision: 12, scale: 2 }),
    settlementMode: varchar('settlement_mode', { length: 16 }),
    status: varchar('status', { length: 24 }).notNull().default('waiting_settlement'),
    warning24SentAt: datetime('warning24_sent_at'),
    blocked48SentAt: datetime('blocked48_sent_at'),
    settledAt: datetime('settled_at'),
    settledAmount: decimal('settled_amount', { precision: 12, scale: 2 }),
    notes: varchar('notes', { length: 255 }),
    createdAt: datetime('created_at'),
  },
  (t) => [
    index('settlements_period_idx').on(t.periodKey),
    index('settlements_courier_idx').on(t.courierId),
    uniqueIndex('uq_settlements_legacy_id').on(t.legacyId),
    uniqueIndex('uq_settlements_courier_period').on(t.courierId, t.periodKey),
  ]
)

// ---------------------------------------------------------------------------
// Banners
// ---------------------------------------------------------------------------
export const banners = mysqlTable(
  'banners',
  {
    id: int('id').autoincrement().primaryKey(),
    legacyId: varchar('legacy_id', { length: 64 }),
    title: varchar('title', { length: 191 }).notNull(),
    imageDesktop: varchar('image_desktop', { length: 255 }),
    imageMobile: varchar('image_mobile', { length: 255 }),
    link: varchar('link', { length: 255 }),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: datetime('created_at'),
  },
  (t) => [index('banners_legacy_idx').on(t.legacyId)]
)

// ---------------------------------------------------------------------------
// Articles (content disimpan sebagai JSON portable text)
// ---------------------------------------------------------------------------
export const articles = mysqlTable(
  'articles',
  {
    id: int('id').autoincrement().primaryKey(),
    legacyId: varchar('legacy_id', { length: 64 }),
    title: varchar('title', { length: 191 }).notNull(),
    slug: varchar('slug', { length: 191 }).notNull(),
    publishedAt: datetime('published_at'),
    category: varchar('category', { length: 32 }).notNull(),
    image: varchar('image', { length: 255 }),
    excerpt: text('excerpt'),
    content: json('content'),
    createdAt: datetime('created_at'),
    updatedAt: datetime('updated_at'),
  },
  (t) => [uniqueIndex('articles_slug_idx').on(t.slug), index('articles_legacy_idx').on(t.legacyId)]
)

// ---------------------------------------------------------------------------
// Incubator
// ---------------------------------------------------------------------------
export const incubatorServices = mysqlTable(
  'incubator_services',
  {
    id: int('id').autoincrement().primaryKey(),
    legacyId: varchar('legacy_id', { length: 64 }),
    title: varchar('title', { length: 191 }).notNull(),
    slug: varchar('slug', { length: 191 }).notNull(),
    description: text('description'),
    iconName: varchar('icon_name', { length: 64 }),
    sortOrder: int('sort_order').notNull().default(0),
  },
  (t) => [uniqueIndex('incubator_services_slug_idx').on(t.slug)]
)

export const incubatorSettings = mysqlTable('incubator_settings', {
  id: int('id').primaryKey(),
  heroImage: varchar('hero_image', { length: 255 }),
  heroTitle: varchar('hero_title', { length: 191 }),
})

// ---------------------------------------------------------------------------
// App settings (singleton, id = 1)
// ---------------------------------------------------------------------------
export const appSettings = mysqlTable('app_settings', {
  id: int('id').primaryKey(),
  adminPhone: varchar('admin_phone', { length: 32 }),
  adminPhone2: varchar('admin_phone_2', { length: 32 }),
  adminPin: varchar('admin_pin', { length: 16 }),
  siteName: varchar('site_name', { length: 191 }),
  defaultShippingFee: decimal('default_shipping_fee', { precision: 12, scale: 2 }).default('6000'),
  courierCommissionAmount: decimal('courier_commission_amount', { precision: 12, scale: 2 }).default('4000'),
  kalurahanFeeAmount: decimal('kalurahan_fee_amount', { precision: 12, scale: 2 }).default('2000'),
  kalurahanItemFee: decimal('kalurahan_item_fee', { precision: 12, scale: 2 }).default('0'),
  defaultCourierFloatCash: decimal('default_courier_float_cash', { precision: 12, scale: 2 }).default('100000'),
  dailySettlementCutoffHour: int('daily_settlement_cutoff_hour').default(16),
  maxSettlementDelayHours: int('max_settlement_delay_hours').default(48),
  financeLedgerStartedAt: datetime('finance_ledger_started_at'),
  isMaintenance: boolean('is_maintenance').notNull().default(false),
  isOperatingHoursEnabled: boolean('is_operating_hours_enabled').notNull().default(false),
  operatingOpenHour: int('operating_open_hour').default(7),
  operatingCloseHour: int('operating_close_hour').default(16),
  operatingClosedMessage: varchar('operating_closed_message', { length: 255 }),
  isDistanceShippingEnabled: boolean('is_distance_shipping_enabled').notNull().default(false),
  shippingBaseKm: decimal('shipping_base_km', { precision: 6, scale: 2 }).default('1.5'),
  shippingExtraFeePerKm: decimal('shipping_extra_fee_per_km', { precision: 12, scale: 2 }).default('1500'),
  shippingMaxFee: decimal('shipping_max_fee', { precision: 12, scale: 2 }).default('20000'),
  shippingRoadFactor: decimal('shipping_road_factor', { precision: 4, scale: 2 }).default('1.30'),
  isSopAutoEnabled: boolean('is_sop_auto_enabled').notNull().default(true),
  isAdminWaLogEnabled: boolean('is_admin_wa_log_enabled').notNull().default(false),
  sopPendingCancelHours: int('sop_pending_cancel_hours').default(24),
  sopStuckWarningHours: int('sop_stuck_warning_hours').default(4),
  sopDeliveredCompleteHours: int('sop_delivered_complete_hours').default(2),
  sopProcessingCancelHours: int('sop_processing_cancel_hours').default(48),
  sopCourierTimeoutMinutes: int('sop_courier_timeout_minutes').default(5),
  sopQrisTimeoutMinutes: int('sop_qris_timeout_minutes').default(20),
  estimatedPrepMinutes: int('estimated_prep_minutes').default(15),
  estimatedDeliveryMinutes: int('estimated_delivery_minutes').default(20),
  sopLastRunAt: datetime('sop_last_run_at'),
  isQrisEnabled: boolean('is_qris_enabled').notNull().default(true),
  qrisMerchantName: varchar('qris_merchant_name', { length: 64 }),
  qrisNmid: varchar('qris_nmid', { length: 32 }),
  qrisStaticPayload: text('qris_static_payload'),
  fonnteToken: text('fonnte_token'),
})

// ---------------------------------------------------------------------------
// Activity Logs (Audit Keamanan & Operasional)
// ---------------------------------------------------------------------------
export const activityLogs = mysqlTable(
  'activity_logs',
  {
    id: int('id').autoincrement().primaryKey(),
    actorRole: varchar('actor_role', { length: 24 }).notNull(),
    actorId: varchar('actor_id', { length: 64 }),
    actorName: varchar('actor_name', { length: 191 }),
    action: varchar('action', { length: 64 }).notNull(),
    entityType: varchar('entity_type', { length: 32 }),
    entityId: varchar('entity_id', { length: 64 }),
    summary: varchar('summary', { length: 255 }),
    metadata: json('metadata'),
    ipAddress: varchar('ip_address', { length: 64 }),
    userAgent: varchar('user_agent', { length: 255 }),
    status: varchar('status', { length: 16 }).notNull().default('success'),
    createdAt: datetime('created_at').notNull(),
  },
  (t) => [
    index('activity_created_idx').on(t.createdAt),
    index('activity_role_created_idx').on(t.actorRole, t.createdAt),
    index('activity_action_created_idx').on(t.action, t.createdAt),
    index('activity_entity_idx').on(t.entityType, t.entityId),
  ]
)

// ---------------------------------------------------------------------------
// Push Subscriptions (Web Push PWA — Android, Desktop, iOS 16.4+ PWA)
// ---------------------------------------------------------------------------
export const pushSubscriptions = mysqlTable(
  'push_subscriptions',
  {
    id: int('id').autoincrement().primaryKey(),
    role: varchar('role', { length: 16 }).notNull(),
    subjectId: varchar('subject_id', { length: 64 }).notNull(),
    endpoint: varchar('endpoint', { length: 512 }).notNull(),
    endpointHash: varchar('endpoint_hash', { length: 64 }).notNull(),
    p256dh: varchar('p256dh', { length: 255 }).notNull(),
    auth: varchar('auth', { length: 255 }).notNull(),
    userAgent: varchar('user_agent', { length: 255 }),
    createdAt: datetime('created_at').notNull(),
    updatedAt: datetime('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('push_sub_endpoint_hash_uq').on(t.endpointHash),
    index('push_sub_role_subject_idx').on(t.role, t.subjectId),
  ]
)