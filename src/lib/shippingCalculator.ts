export interface GeoPoint {
  lat: number
  lng: number
}

export interface DusunOption extends GeoPoint {
  name: string
}

/**
 * Titik pusat dusun/pedukuhan di Kalurahan Pondokrejo (bersumber dari public/geo/pondokrejo-toponimi.geojson)
 */
export const PONDOKREJO_DUSUNS: DusunOption[] = [
  { name: 'Badalan', lat: -7.66067, lng: 110.31087 },
  { name: 'Balan', lat: -7.66859, lng: 110.29877 },
  { name: 'Banjararjo', lat: -7.66388, lng: 110.30827 },
  { name: 'Cemororejo', lat: -7.6748, lng: 110.30295 },
  { name: 'Dukuh', lat: -7.66588, lng: 110.31646 },
  { name: 'Gaten', lat: -7.67344, lng: 110.30044 },
  { name: 'Glagahombo', lat: -7.66948, lng: 110.30856 },
  { name: 'Jenengan', lat: -7.66953, lng: 110.30295 },
  { name: 'Jetiswonolelo', lat: -7.67266, lng: 110.31427 },
  { name: 'Jlapan', lat: -7.66201, lng: 110.30262 },
  { name: 'Jlopo', lat: -7.65551, lng: 110.30785 },
  { name: 'Karanglo', lat: -7.6658, lng: 110.313 },
  { name: 'Kragan', lat: -7.65955, lng: 110.31762 },
  { name: 'Mlesen', lat: -7.6667, lng: 110.2994 },
  { name: 'Ngemplak', lat: -7.67556, lng: 110.29802 },
  { name: 'Ngentak', lat: -7.65367, lng: 110.31106 },
  { name: 'Pisangan', lat: -7.67229, lng: 110.30204 },
  { name: 'Plotengan', lat: -7.65564, lng: 110.31236 },
  { name: 'Plotengan Wetan', lat: -7.659, lng: 110.31486 },
  { name: 'Rebobong Lor', lat: -7.67396, lng: 110.3093 },
  { name: 'Tanjung', lat: -7.66939, lng: 110.29751 },
  { name: 'Tegal', lat: -7.67282, lng: 110.30371 },
  { name: 'Tegaljetis', lat: -7.67116, lng: 110.31528 },
  { name: 'Tegalkrasak', lat: -7.6533, lng: 110.31434 },
  { name: 'Watupecah', lat: -7.66813, lng: 110.30292 },
  { name: 'Wonokerto', lat: -7.65632, lng: 110.31558 },
]

export interface DistanceShippingConfig {
  isDistanceShippingEnabled?: boolean
  defaultShippingFee?: number
  courierCommissionAmount?: number
  kalurahanFeeAmount?: number
  shippingBaseKm?: number
  shippingExtraFeePerKm?: number
  shippingMaxFee?: number
}

export interface DistanceShippingResult {
  shippingFee: number
  courierCommissionAmount: number
  kalurahanFeeAmount: number
  distanceKm: number | null
  isDistanceBased: boolean
}

const VILLAGE_ROAD_FACTOR = 1.3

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

  let maxRoadKm = 0
  for (const v of validVendors) {
    const roadKm = haversineKm(v, params.destinationPoint) * VILLAGE_ROAD_FACTOR
    if (roadKm > maxRoadKm) maxRoadKm = roadKm
  }

  const roundedKm = Math.round(maxRoadKm * 10) / 10
  const baseKm = Math.max(0.5, Number(cfg.shippingBaseKm ?? 2))
  const extraPerKm = Math.max(0, Number(cfg.shippingExtraFeePerKm ?? 2000))
  const maxFee = Math.max(baseFee, Number(cfg.shippingMaxFee ?? 15000))

  const extraSteps = Math.max(0, Math.ceil(roundedKm - baseKm))
  const computedFee = Math.min(maxFee, baseFee + extraSteps * extraPerKm)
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

const DUSUN_ALIASES: Array<[RegExp, string]> = [
  [/banjar\s*harjo/g, 'banjararjo'],
  [/banjar\s*arjo/g, 'banjararjo'],
  [/glagah\s*ombo/g, 'glagahombo'],
  [/tegal\s*jetis/g, 'tegaljetis'],
  [/jetis\s*wonolelo/g, 'jetiswonolelo'],
  [/tegal\s*krasak/g, 'tegalkrasak'],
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
