export interface GeoPoint {
  lat: number
  lng: number
}

export interface DusunOption extends GeoPoint {
  name: string
}

/** Nilai khusus dropdown checkout untuk pembeli di luar 9 padukuhan Pondokrejo. */
export const OUTSIDE_PONDOKREJO_VALUE = 'LUAR_PONDOKREJO'

/**
 * 9 padukuhan resmi Kalurahan Pondokrejo yang dipakai perhitungan ongkir.
 * Koordinat adalah titik pusat dusun (sumber: public/geo/pondokrejo-toponimi.geojson).
 */
export const PONDOKREJO_DUSUNS: DusunOption[] = [
  { name: 'Banjarharjo', lat: -7.66388, lng: 110.30827 },
  { name: 'Dukuh', lat: -7.66588, lng: 110.31646 },
  { name: 'Glagahombo', lat: -7.66948, lng: 110.30856 },
  { name: 'Jlapan', lat: -7.66201, lng: 110.30262 },
  { name: 'Jlopo', lat: -7.65551, lng: 110.30785 },
  { name: 'Karanglo', lat: -7.6658, lng: 110.313 },
  { name: 'Ngentak', lat: -7.65367, lng: 110.31106 },
  { name: 'Plotengan', lat: -7.65564, lng: 110.31236 },
  { name: 'Watupecah', lat: -7.66813, lng: 110.30292 },
]

export interface DistanceShippingConfig {
  isDistanceShippingEnabled?: boolean
  defaultShippingFee?: number
  courierCommissionAmount?: number
  kalurahanFeeAmount?: number
  shippingBaseKm?: number
  shippingExtraFeePerKm?: number
  shippingMaxFee?: number
  /** Faktor pengali jarak lurus ke estimasi jarak jalan (default 1.3). */
  shippingRoadFactor?: number
}

export interface DistanceShippingResult {
  shippingFee: number
  courierCommissionAmount: number
  kalurahanFeeAmount: number
  distanceKm: number | null
  isDistanceBased: boolean
}

const VILLAGE_ROAD_FACTOR = 1.3
const FEE_ROUNDING_STEP = 500

function resolveRoadFactor(raw?: number | null): number {
  const n = Number(raw)
  if (!Number.isFinite(n) || n < 1.0) return VILLAGE_ROAD_FACTOR
  return Math.min(3.0, n)
}

export function haversineKm(a: GeoPoint, b: GeoPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const R = 6371
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const sinLat = Math.sin(dLat / 2)
  const sinLng = Math.sin(dLng / 2)
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h))
}

export function isValidGeoPoint(p: unknown): p is GeoPoint {
  if (!p || typeof p !== 'object') return false
  const pt = p as GeoPoint
  return (
    typeof pt.lat === 'number' &&
    typeof pt.lng === 'number' &&
    Number.isFinite(pt.lat) &&
    Number.isFinite(pt.lng) &&
    Math.abs(pt.lat) > 0.001 &&
    Math.abs(pt.lng) > 0.001
  )
}

/**
 * Menghitung ongkir dan upah kurir berdasarkan jarak terjauh antara titik lapak penjual dan titik tujuan pembeli.
 * Jika mode jarak tidak aktif atau koordinat belum lengkap, fallback aman ke tarif flat defaultShippingFee.
 */
export function calculateDistanceShipping(params: {
  vendorPoints: Array<GeoPoint | null | undefined>
  destinationPoint?: GeoPoint | null
  config?: DistanceShippingConfig | null
}): DistanceShippingResult {
  const cfg = params.config || {}
  const baseFee = Math.max(0, Number(cfg.defaultShippingFee ?? 6000))
  const baseKalurahan = Math.max(0, Number(cfg.kalurahanFeeAmount ?? 2000))
  const baseCourier = Math.max(
    0,
    Number(cfg.courierCommissionAmount ?? Math.max(0, baseFee - baseKalurahan))
  )

  const flatKalurahan = Math.min(baseKalurahan, baseFee)
  const flatCourier = Math.min(baseCourier, Math.max(0, baseFee - flatKalurahan))

  const validVendors = params.vendorPoints.filter(isValidGeoPoint)
  if (
    !cfg.isDistanceShippingEnabled ||
    !isValidGeoPoint(params.destinationPoint) ||
    validVendors.length === 0
  ) {
    return {
      shippingFee: baseFee,
      courierCommissionAmount: flatCourier,
      kalurahanFeeAmount: flatKalurahan,
      distanceKm: null,
      isDistanceBased: false,
    }
  }

  const roadFactor = resolveRoadFactor(cfg.shippingRoadFactor)
  let maxRoadKm = 0
  for (const v of validVendors) {
    const roadKm = haversineKm(v, params.destinationPoint) * roadFactor
    if (roadKm > maxRoadKm) maxRoadKm = roadKm
  }

  const roundedKm = Math.round(maxRoadKm * 10) / 10
  const baseKm = Math.max(0.1, Number(cfg.shippingBaseKm ?? 1.5))
  const extraPerKm = Math.max(0, Number(cfg.shippingExtraFeePerKm ?? 2000))
  const maxFee = Math.max(baseFee, Number(cfg.shippingMaxFee ?? 20000))

  const overKm = Math.max(0, roundedKm - baseKm)
  const surcharge =
    overKm > 0
      ? Math.ceil((overKm * extraPerKm) / FEE_ROUNDING_STEP) * FEE_ROUNDING_STEP
      : 0
  const computedFee = Math.min(maxFee, baseFee + surcharge)
  const kalurahanFee = Math.min(baseKalurahan, computedFee)
  const courierFee = Math.max(0, computedFee - kalurahanFee)

  return {
    shippingFee: computedFee,
    courierCommissionAmount: courierFee,
    kalurahanFeeAmount: kalurahanFee,
    distanceKm: roundedKm,
    isDistanceBased: true,
  }
}

const DUSUNS_BY_LENGTH = [...PONDOKREJO_DUSUNS].sort(
  (a, b) => b.name.length - a.name.length
)

export interface DusunShippingConfig {
  defaultShippingFee?: number
  courierCommissionAmount?: number
  kalurahanFeeAmount?: number
  /** Jarak gratis antar padukuhan (km). Default 1.5 */
  shippingBaseKm?: number
  /** Tambahan per km melewati jarak gratis. Default 1500 */
  shippingExtraFeePerKm?: number
  /** Ongkir maksimum. Default 20000 */
  shippingMaxFee?: number
  /** Faktor pengali jarak lurus ke estimasi jarak jalan (default 1.3). */
  shippingRoadFactor?: number
}

export interface DusunShippingResult {
  shippingFee: number
  courierCommissionAmount: number
  kalurahanFeeAmount: number
  /** Jumlah padukuhan unik yang ikut ditanggung */
  dusunCount: number
  /** Jarak jalan terjauh antar padukuhan yang terlibat (km) */
  spreadKm: number
  /** Tambahan hasil komponen jarak (sudah dibulatkan) */
  distanceSurcharge: number
  dusuns: string[]
}

export interface DusunDeliveryContext {
  vendorPoints?: Array<GeoPoint | null | undefined>
  destinationPoint?: GeoPoint | null
  isDistanceShippingEnabled?: boolean
}

/**
 * Ongkir multi-padukuhan: 6.000 x jumlah padukuhan unik, plus tambahan jarak
 * bila jarak terjauh antar padukuhan ATAU jarak terjauh penjual -> pembeli
 * melewati ambang gratis.
 *
 * Contoh (9 padukuhan resmi, sebaran maksimum 2,39 km):
 *   1 dusun dekat -> 6.000 | 1 dusun >5 km (luar desa) -> 6.000 + tambahan jarak
 *   2 dusun dekat -> 12.000 | 2 dusun terjauh -> 13.500
 */
export function calculateDusunShipping(
  dusunNames: Array<string | null | undefined>,
  config?: DusunShippingConfig | null,
  deliveryContext?: DusunDeliveryContext | null
): DusunShippingResult {
  const cfg = config || {}
  const baseFee = Math.max(0, Number(cfg.defaultShippingFee ?? 6000))
  const kalurahanShare = Math.max(0, Number(cfg.kalurahanFeeAmount ?? 2000))
  const courierShare = Math.max(
    0,
    Number(
      cfg.courierCommissionAmount ??
        Math.max(0, baseFee - kalurahanShare)
    )
  )
  const thresholdKm = Math.max(0, Number(cfg.shippingBaseKm ?? 1.5))
  const extraPerKm = Math.max(0, Number(cfg.shippingExtraFeePerKm ?? 1500))
  const maxFee = Math.max(baseFee, Number(cfg.shippingMaxFee ?? 20000))

  // Padukuhan unik yang dikenali sistem (nama tidak valid diabaikan)
  const known = new Map<string, GeoPoint>(
    PONDOKREJO_DUSUNS.map((d) => [d.name, { lat: d.lat, lng: d.lng }])
  )
  const uniqueDusun: string[] = []
  for (const raw of dusunNames) {
    if (typeof raw !== 'string') continue
    const name = raw.trim()
    if (!name || !known.has(name)) continue
    if (!uniqueDusun.includes(name)) uniqueDusun.push(name)
  }

  const emptyResult = (fee: number): DusunShippingResult => {
    const kalurahanFee = Math.min(kalurahanShare, fee)
    const courierFee = Math.max(0, fee - kalurahanFee)
    return {
      shippingFee: fee,
      courierCommissionAmount: courierShare === 0 ? 0 : courierFee,
      kalurahanFeeAmount: kalurahanFee,
      dusunCount: uniqueDusun.length,
      spreadKm: 0,
      distanceSurcharge: 0,
      dusuns: uniqueDusun,
    }
  }

  if (uniqueDusun.length === 0) return emptyResult(baseFee)

  const roadFactor = resolveRoadFactor(cfg.shippingRoadFactor)
  // Jarak jalan terjauh antar padukuhan penjual yang terlibat (bukan titik tengah)
  let spreadKm = 0
  for (let i = 0; i < uniqueDusun.length; i++) {
    for (let j = i + 1; j < uniqueDusun.length; j++) {
      const km =
        haversineKm(known.get(uniqueDusun[i]!)!, known.get(uniqueDusun[j]!)!) *
        roadFactor
      if (km > spreadKm) spreadKm = km
    }
  }

  // Perhitungkan pula jarak terjauh dari lapak penjual ke titik tujuan pembeli
  // saat mode ongkir berbasis jarak aktif dan koordinat tujuan tersedia.
  if (
    deliveryContext?.isDistanceShippingEnabled &&
    isValidGeoPoint(deliveryContext.destinationPoint)
  ) {
    const dest = deliveryContext.destinationPoint
    const validVendorPoints = (deliveryContext.vendorPoints || []).filter(isValidGeoPoint)
    const originPoints =
      validVendorPoints.length > 0
        ? validVendorPoints
        : uniqueDusun.map((d) => known.get(d)!).filter(Boolean)
    for (const origin of originPoints) {
      const buyerRoadKm = haversineKm(origin, dest) * roadFactor
      if (buyerRoadKm > spreadKm) spreadKm = buyerRoadKm
    }
  }

  const overKm = Math.max(0, spreadKm - thresholdKm)
  const surcharge =
    overKm > 0
      ? Math.ceil((overKm * extraPerKm) / FEE_ROUNDING_STEP) * FEE_ROUNDING_STEP
      : 0
  const shippingFee = Math.min(maxFee, baseFee * uniqueDusun.length + surcharge)

  const kalurahanFee = Math.min(kalurahanShare, shippingFee)
  const courierFee = Math.max(0, shippingFee - kalurahanFee)

  return {
    shippingFee,
    courierCommissionAmount: courierShare === 0 ? 0 : courierFee,
    kalurahanFeeAmount: kalurahanFee,
    dusunCount: uniqueDusun.length,
    spreadKm: Math.round(spreadKm * 100) / 100,
    distanceSurcharge: surcharge,
    dusuns: uniqueDusun,
  }
}

const DUSUN_ALIASES: Array<[RegExp, string]> = [
  [/banjar\s*arjo/g, 'banjarharjo'],
  [/banjar\s*harjo/g, 'banjarharjo'],
  [/glagah\s*ombo/g, 'glagahombo'],
  [/glagah\s*hombo/g, 'glagahombo'],
]

export function resolveLocationPoint(entity?: {
  latitude?: number | null
  longitude?: number | null
  dusun?: string | null
  address?: string | null
} | null): GeoPoint | null {
  if (!entity) return null
  const explicit = {
    lat: Number(entity.latitude),
    lng: Number(entity.longitude),
  }
  if (
    typeof entity.latitude === 'number' &&
    typeof entity.longitude === 'number' &&
    isValidGeoPoint(explicit)
  ) {
    return explicit
  }

  let haystack = [entity.dusun, entity.address]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .join(' ')
    .toLowerCase()
  if (!haystack) return null

  for (const [pattern, replacement] of DUSUN_ALIASES) {
    haystack = haystack.replace(pattern, replacement)
  }

  for (const d of DUSUNS_BY_LENGTH) {
    if (haystack.includes(d.name.toLowerCase())) {
      return { lat: d.lat, lng: d.lng }
    }
  }
  return null
}

/**
 * Kembalikan nama dusun kanonik (sesuai `PONDOKREJO_DUSUNS`) dari teks alamat/bebas.
 * Dipakai untuk normalisasi dusun pada vendor, order, dan backfill data lama.
 * Mengembalikan `null` bila tidak ada dusun yang cocok.
 */
export function resolveDusunName(
  entity?: { dusun?: string | null; address?: string | null } | null
): string | null {
  if (!entity) return null

  const normalize = (raw: string): string => {
    let out = raw.toLowerCase()
    for (const [pattern, replacement] of DUSUN_ALIASES) {
      out = out.replace(pattern, replacement)
    }
    return out
  }

  const pick = (haystack: string): string | null => {
    if (!haystack) return null
    for (const d of DUSUNS_BY_LENGTH) {
      if (haystack.includes(d.name.toLowerCase())) {
        return d.name
      }
    }
    return null
  }

  // Dusun eksplisit (dari <select>) selalu menang atas tebakan teks alamat
  if (typeof entity.dusun === 'string' && entity.dusun.trim()) {
    const fromDusun = pick(normalize(entity.dusun))
    if (fromDusun) return fromDusun
  }

  const addressText =
    typeof entity.address === 'string' ? normalize(entity.address) : ''
  return pick(addressText)
}

export function computeVendorOriginPoint(
  vendors: Array<
    | GeoPoint
    | {
        latitude?: number | null
        longitude?: number | null
        dusun?: string | null
        address?: string | null
      }
    | null
    | undefined
  >
): GeoPoint | null {
  const validPoints: GeoPoint[] = []
  for (const v of vendors || []) {
    if (!v) continue
    if ('lat' in v && 'lng' in v && isValidGeoPoint(v)) {
      validPoints.push({ lat: v.lat, lng: v.lng })
      continue
    }
    const resolved = resolveLocationPoint(v as any)
    if (resolved) validPoints.push(resolved)
  }
  if (validPoints.length === 0) return null
  const sum = validPoints.reduce(
    (acc, pt) => ({ lat: acc.lat + pt.lat, lng: acc.lng + pt.lng }),
    { lat: 0, lng: 0 }
  )
  return {
    lat: sum.lat / validPoints.length,
    lng: sum.lng / validPoints.length,
  }
}

export function estimateVillageRoadKm(a: GeoPoint, b: GeoPoint): number {
  return haversineKm(a, b) * VILLAGE_ROAD_FACTOR
}

const OUTSIDE_VILLAGE_KEYWORDS = [
  'margoagung',
  'margokaton',
  'margodadi',
  'margomulyo',
  'margorejo',
  'seyegan',
  'banyurejo',
  'sumberrejo',
  'lumbungrejo',
  'tlogorejo',
  'mororejo',
  'minggir',
  'sendangrejo',
  'sendangagung',
  'sendangmulyo',
  'caturharjo',
  'triharjo',
  'pendowoharjo',
  'mlati',
  'turi',
]

/**
 * Deteksi sederhana apakah teks alamat mengarah ke luar Kalurahan Pondokrejo
 * (mis. Margoagung Seyegan, Banyurejo Tempel, Sumberrejo) tanpa menyebut
 * "pondokrejo" atau salah satu dari 9 padukuhan resmi.
 */
export function detectOutsidePondokrejoAddress(address?: string | null): boolean {
  if (!address || typeof address !== 'string') return false
  const lower = address.toLowerCase()
  if (lower.includes('pondokrejo')) return false
  for (const d of DUSUNS_BY_LENGTH) {
    if (lower.includes(d.name.toLowerCase())) return false
  }
  for (const [pattern] of DUSUN_ALIASES) {
    pattern.lastIndex = 0
    if (pattern.test(lower)) return false
  }
  return OUTSIDE_VILLAGE_KEYWORDS.some((kw) => new RegExp(`\\b${kw}\\b`, 'i').test(lower))
}
