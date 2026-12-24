export interface IncompletePartnerItem {
  id: string
  role: 'courier' | 'vendor'
  name: string
  phone: string
  missing: string[]
}

export interface IncompletePartnersResult {
  couriers: IncompletePartnerItem[]
  vendors: IncompletePartnerItem[]
  total: number
}

function hasValidCoord(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    !(lat === 0 && lng === 0)
  )
}

function getMissingFields(entity: any): string[] {
  const missing: string[] = []
  if (!String(entity?.phone || '').trim()) missing.push('No. WA')
  if (!String(entity?.dusun || '').trim()) missing.push('Padukuhan')
  if (!String(entity?.address || '').trim()) missing.push('Alamat')
  if (!hasValidCoord(entity?.latitude, entity?.longitude)) missing.push('Titik GPS')
  return missing
}

export function findIncompletePartners(
  vendors: any[] = [],
  couriers: any[] = []
): IncompletePartnersResult {
  const incompleteCouriers: IncompletePartnerItem[] = []
  for (const c of couriers) {
    const missing = getMissingFields(c)
    if (missing.length > 0) {
      incompleteCouriers.push({
        id: String(c?._id || c?.id || c?.name || ''),
        role: 'courier',
        name: String(c?.name || 'Kurir tanpa nama'),
        phone: String(c?.phone || '').trim(),
        missing,
      })
    }
  }

  const incompleteVendors: IncompletePartnerItem[] = []
  for (const v of vendors) {
    const missing = getMissingFields(v)
    if (missing.length > 0) {
      incompleteVendors.push({
        id: String(v?._id || v?.id || v?.name || ''),
        role: 'vendor',
        name: String(v?.name || 'Toko tanpa nama'),
        phone: String(v?.phone || '').trim(),
        missing,
      })
    }
  }

  return {
    couriers: incompleteCouriers,
    vendors: incompleteVendors,
    total: incompleteCouriers.length + incompleteVendors.length,
  }
}
