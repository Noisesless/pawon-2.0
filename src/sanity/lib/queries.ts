import { defineQuery } from 'next-sanity'

export const PRODUCTS_QUERY = defineQuery(`
  *[_type == "product" && !(_id in path("drafts.**")) && vendor->isOpen != false && (!defined($search) || name match $search + "*")] | order(_createdAt desc) {
    _id,
    name,
    "slug": slug.current,
    price,
    stock,
    image,
    isBestSeller,
    isPromo,
    promoDiscount,
    "vendor": vendor->{
      name,
      "slug": slug.current,
      isVerified,
      isOpen,
      closingMessage,
      ratingAvg,
      ratingCount
    },
    "categories": categories[]->{
      name,
      "slug": slug.current
    }
  }
`)

export const STOREFRONT_PRODUCTS_QUERY = defineQuery(`
  *[_type == "product"
    && !(_id in path("drafts.**"))
    && vendor->isOpen != false
    && (!defined($search) || name match $search + "*")
    && (!defined($category) || $category in categories[]->slug.current)
    && (!defined($minPrice) || price >= $minPrice)
    && (!defined($maxPrice) || price <= $maxPrice)
  ] | order(_createdAt desc) {
    _id,
    name,
    "slug": slug.current,
    price,
    stock,
    image,
    isBestSeller,
    isPromo,
    promoDiscount,
    "vendor": vendor->{
      name,
      "slug": slug.current,
      isVerified,
      isOpen,
      closingMessage,
      ratingAvg,
      ratingCount
    },
    "categories": categories[]->{
      name,
      "slug": slug.current
    }
  }
`)

export const BEST_SELLERS_QUERY = defineQuery(`
  *[_type == "product" && !(_id in path("drafts.**")) && vendor->isOpen != false && isBestSeller == true] | order(_createdAt desc) [0...8] {
    _id,
    name,
    "slug": slug.current,
    price,
    stock,
    image,
    isBestSeller,
    isPromo,
    promoDiscount,
    "vendor": vendor->{
      name,
      "slug": slug.current,
      isVerified,
      isOpen,
      closingMessage,
      ratingAvg,
      ratingCount
    }
  }
`)

export const PROMO_PRODUCTS_QUERY = defineQuery(`
  *[_type == "product" && !(_id in path("drafts.**")) && vendor->isOpen != false && isPromo == true] | order(_createdAt desc) [0...8] {
    _id,
    name,
    "slug": slug.current,
    price,
    stock,
    image,
    isBestSeller,
    isPromo,
    promoDiscount,
    "vendor": vendor->{
      name,
      "slug": slug.current,
      isVerified,
      isOpen,
      closingMessage,
      ratingAvg,
      ratingCount
    }
  }
`)

export const ORDER_PRODUCT_FREQUENCY_QUERY = defineQuery(`
  *[_type == "order" && !(_id in path("drafts.**")) && status != "cancelled" && orderCategory != "service"] {
    items[] {
      quantity,
      "productId": product._ref
    }
  }
`)

export const BANNERS_QUERY = defineQuery(`
  *[_type == "banner" && isActive == true] | order(_createdAt desc) {
    _id,
    title,
    imageDesktop,
    imageMobile,
    link
  }
`)

export const CATEGORIES_QUERY = defineQuery(`
  *[_type == "category" && !(_id in path("drafts.**"))] | order(name asc) {
    _id,
    name,
    "slug": slug.current,
    targetType,
    image,
    "productCount": count(*[_type == "product" && !(_id in path("drafts.**")) && vendor->isOpen != false && references(^._id)]),
    "serviceCount": count(*[_type == "service" && !(_id in path("drafts.**")) && vendor->isOpen != false && references(^._id)])
  }
`)

export const PRODUCT_BY_SLUG_QUERY = defineQuery(`
  *[_type == "product" && slug.current == $slug][0] {
    _id,
    name,
    "slug": slug.current,
    price,
    stock,
    description,
    image,
    isBestSeller,
    isPromo,
    promoDiscount,
    "vendor": vendor->{
      name,
      phone,
      address,
      "slug": slug.current,
      isVerified,
      isOpen,
      closingMessage
    }
  }
`)

export const VENDORS_QUERY = defineQuery(`
  *[_type == "vendor" && isVerified == true && isOpen != false] | order(name asc) {
    _id,
    name,
    "slug": slug.current,
    logo,
    address,
    description,
    isVerified,
    ratingAvg,
    ratingCount
  }
`)

export const VENDOR_BY_SLUG_QUERY = defineQuery(`
  *[_type == "vendor" && slug.current == $slug][0] {
    _id,
    name,
    "slug": slug.current,
    logo,
    address,
    description,
    phone,
    isVerified,
    ratingAvg,
    ratingCount
  }
`)

export const PRODUCTS_BY_VENDOR_QUERY = defineQuery(`
  *[_type == "product" && vendor->slug.current == $slug] | order(_createdAt desc) {
    _id,
    name,
    "slug": slug.current,
    price,
    stock,
    image,
    isBestSeller,
    isPromo,
    promoDiscount,
    "vendor": vendor->{
      name,
      "slug": slug.current,
      isVerified,
      isOpen,
      closingMessage,
      ratingAvg,
      ratingCount
    }
  }
`)

export const SERVICES_QUERY = defineQuery(`
  *[_type == "service" && !(_id in path("drafts.**")) && vendor->isOpen != false && (!defined($search) || name match $search + "*")] | order(_createdAt desc) {
    _id,
    name,
    "slug": slug.current,
    price,
    priceType,
    image,
    isBestSeller,
    isPromo,
    promoDiscount,
    "vendor": vendor->{
      name,
      "slug": slug.current,
      isVerified,
      ratingAvg,
      ratingCount
    },
    "categories": categories[]->{
      name,
      "slug": slug.current
    }
  }
`)

export const SERVICE_BY_SLUG_QUERY = defineQuery(`
  *[_type == "service" && slug.current == $slug][0] {
    _id,
    name,
    "slug": slug.current,
    price,
    priceType,
    description,
    image,
    isBestSeller,
    isPromo,
    promoDiscount,
    "vendor": vendor->{
      name,
      phone,
      address,
      "slug": slug.current,
      isVerified,
      isOpen,
      closingMessage
    }
  }
`)

export const SERVICES_BY_VENDOR_QUERY = defineQuery(`
  *[_type == "service" && vendor->slug.current == $slug] | order(_createdAt desc) {
    _id,
    name,
    "slug": slug.current,
    price,
    priceType,
    image,
    isBestSeller,
    isPromo,
    promoDiscount,
    "vendor": vendor->{
      name,
      "slug": slug.current,
      isVerified,
      isOpen,
      closingMessage,
      ratingAvg,
      ratingCount
    }
  }
`)

export const ARTICLES_QUERY = defineQuery(`
  *[_type == "article"] | order(publishedAt desc) {
    _id,
    title,
    "slug": slug.current,
    publishedAt,
    category,
    image,
    excerpt
  }
`)

export const LATEST_ARTICLES_QUERY = defineQuery(`
  *[_type == "article"] | order(publishedAt desc) [0...3] {
    _id,
    title,
    "slug": slug.current,
    publishedAt,
    category,
    image,
    excerpt
  }
`)

export const ARTICLE_BY_SLUG_QUERY = defineQuery(`
  *[_type == "article" && slug.current == $slug][0] {
    _id,
    title,
    "slug": slug.current,
    publishedAt,
    category,
    image,
    excerpt,
    content
  }
`)

export const INCUBATOR_SERVICES_QUERY = defineQuery(`
  *[_type == "incubatorService"] | order(order asc) {
    _id,
    title,
    "slug": slug.current,
    description,
    iconName,
    order
  }
`)

export const INCUBATOR_SERVICE_BY_SLUG_QUERY = defineQuery(`
  *[_type == "incubatorService" && slug.current == $slug][0] {
    _id,
    title,
    "slug": slug.current,
    description,
    iconName,
    order,
    "adminPhone": coalesce(
      *[_type == "appSettings"] | order(_updatedAt desc)[0].adminPhone,
      "+62895325586281"
    )
  }
`)

export const INCUBATOR_SETTINGS_QUERY = defineQuery(`
  {
    "image": coalesce(
      *[_type == "incubatorSettings"] | order(_updatedAt desc)[0].heroImage,
      *[_type == "article" && title == "Aset Visual Inkubator UMKM"][0].image
    ),
    "heroTitle": *[_type == "incubatorSettings"] | order(_updatedAt desc)[0].heroTitle,
    "adminPhone": coalesce(
      *[_type == "appSettings"] | order(_updatedAt desc)[0].adminPhone,
      "+62895325586281"
    )
  }
`)

export const APP_SETTINGS_QUERY = defineQuery(`
  *[_type == "appSettings"] | order(_updatedAt desc)[0] {
    _id,
    adminPhone,
    adminPin,
    defaultShippingFee,
    siteName,
    defaultShippingFee,
    courierCommissionAmount,
    kalurahanFeeAmount,
    defaultCourierFloatCash,
    dailySettlementCutoffHour,
    maxSettlementDelayHours,
    financeLedgerStartedAt,
    isMaintenance,
    isOperatingHoursEnabled,
    operatingOpenHour,
    operatingCloseHour,
    operatingClosedMessage,
    isDistanceShippingEnabled,
    shippingBaseKm,
    shippingExtraFeePerKm,
    shippingMaxFee,
    shippingMode,
    shippingCrossDusunFee,
    isQrisEnabled,
    qrisMerchantName,
    qrisNmid,
    qrisStaticPayload,
    isSopAutoEnabled,
    sopPendingCancelHours,
    sopStuckWarningHours,
    sopDeliveredCompleteHours,
    sopProcessingCancelHours,
    sopCourierTimeoutMinutes,
    sopQrisTimeoutMinutes,
    estimatedPrepMinutes,
    estimatedDeliveryMinutes,
    sopLastRunAt
  }
`)

export const ORDER_BY_NUMBER_QUERY = defineQuery(`
  *[_type == "order" && orderNumber == $orderNumber][0] {
    _id,
    orderNumber,
    orderCategory,
    serviceDate,
    customerName,
    customerPhone,
    status,
    totalAmount,
    shippingFee,
    shippingDistanceKm,
    isDistanceBasedShipping,
    paymentMethod,
    paymentStatus,
    deliveryAddress,
    courierOfferedAt,
    autoResolutionReason,
    cancellationReason,
    refundRequestedAt,
    refundedAt,
    refundNote,
    processingAt,
    acceptedAt,
    deliveringAt,
    deliveredAt,
    estimatedPrepMinutes,
    estimatedDeliveryMinutes,
    hasSubmittedReview,
    _createdAt,
    "serviceItem": serviceItem->{
      name,
      price,
      priceType,
      "vendor": vendor->{ _id, name, "slug": slug.current }
    },
    "items": items[] {
      _key,
      quantity,
      price,
      note,
      productNameSnapshot,
      vendorNameSnapshot,
      "product": product->{
        name,
        image,
        "vendor": vendor->{ _id, name, "slug": slug.current }
      }
    },
    serviceNameSnapshot,
    "courier": courier->{
      _id,
      name,
      phone,
      vehicleInfo,
      plateNumber,
      ratingAvg,
      ratingCount,
      "photoUrl": photo.asset->url
    }
  }
`)
