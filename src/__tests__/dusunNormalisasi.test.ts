import { describe, it, expect } from 'vitest'
import {
  resolveDusunName,
  resolveLocationPoint,
  calculateDusunShipping,
  PONDOKREJO_DUSUNS,
} from '@/lib/shippingCalculator'

/**
 * 9 padukuhan resmi Pondokrejo yang dipakai perhitungan ongkir.
 */
const OFFICIAL_DUSUNS = [
  'Banjarharjo',
  'Dukuh',
  'Glagahombo',
  'Jlapan',
  'Jlopo',
  'Karanglo',
  'Ngentak',
  'Plotengan',
  'Watupecah',
]

describe('daftar dusun resmi', () => {
  it('tepat 9 padukuhan resmi', () => {
    expect(PONDOKREJO_DUSUNS.map((d) => d.name).sort()).toEqual(
      [...OFFICIAL_DUSUNS].sort()
    )
  })
})

describe('resolveDusunName', () => {
  it('mencakup seluruh 9 padukuhan resmi', () => {
    const canonical = new Set(PONDOKREJO_DUSUNS.map((d) => d.name))
    for (const name of OFFICIAL_DUSUNS) {
      expect(canonical.has(name)).toBe(true)
    }
  })

  it('menormalkan ejaan alias (Banjararjo, Glagah Ombo)', () => {
    expect(resolveDusunName({ address: 'Banjararjo RT 003/015' })).toBe('Banjarharjo')
    expect(resolveDusunName({ address: 'Glagah Ombo Rt 05' })).toBe('Glagahombo')
    expect(resolveDusunName({ address: 'Jl. Banjararjo no.1' })).toBe('Banjarharjo')
  })

  it('mengembalikan null bila bukan dusun resmi', () => {
    // Mlesen & Glagahmalang bukan padukuhan resmi
    expect(resolveDusunName({ dusun: 'Mlesen' })).toBeNull()
    expect(resolveDusunName({ address: 'Jl. Merdeka 12' })).toBeNull()
    expect(resolveDusunName({ address: '' })).toBeNull()
    expect(resolveDusunName(null)).toBeNull()
  })

  it('mengutamakan dusun eksplisit daripada teks alamat', () => {
    expect(resolveDusunName({ dusun: 'Jlapan', address: 'Jl. Karanglo' })).toBe('Jlapan')
  })
})

describe('calculateDusunShipping', () => {
  const cfg = {
    defaultShippingFee: 6000,
    courierCommissionAmount: 4000,
    kalurahanFeeAmount: 2000,
    shippingBaseKm: 1.5,
    shippingExtraFeePerKm: 1500,
    shippingMaxFee: 20000,
  }

  it('beberapa order dalam 1 padukuhan tetap 6.000', () => {
    const res = calculateDusunShipping(['Jlapan', 'Jlapan', 'Jlapan'], cfg)
    expect(res.shippingFee).toBe(6000)
    expect(res.dusunCount).toBe(1)
    expect(res.distanceSurcharge).toBe(0)
    expect(res.courierCommissionAmount).toBe(4000)
    expect(res.kalurahanFeeAmount).toBe(2000)
  })

  it('2 padukuhan berdekatan tetap 12.000 tanpa tambahan jarak', () => {
    const res = calculateDusunShipping(['Jlapan', 'Watupecah'], cfg)
    expect(res.shippingFee).toBe(12000)
    expect(res.distanceSurcharge).toBe(0)
  })

  it('menambah jarak bila melewati ambang 1,5 km', () => {
    const res = calculateDusunShipping(['Watupecah', 'Ngentak'], cfg)
    // Sebaran terjauh 2,39 km -> (2,39 - 1,5) x 1.500 dibulatkan ke atas 500
    expect(res.distanceSurcharge).toBe(1500)
    expect(res.shippingFee).toBe(13500)
  })

  it('3 padukuhan = 18.000 dasar plus tambahan jarak', () => {
    const res = calculateDusunShipping(['Jlapan', 'Glagahombo', 'Dukuh'], cfg)
    expect(res.dusunCount).toBe(3)
    expect(res.shippingFee).toBe(19000)
  })

  it('membulatkan ke atas kelipatan 500', () => {
    const res = calculateDusunShipping(['Watupecah', 'Ngentak'], cfg)
    expect(res.distanceSurcharge % 500).toBe(0)
  })

  it('menghormati plafon 20.000', () => {
    const res = calculateDusunShipping(OFFICIAL_DUSUNS, cfg)
    expect(res.shippingFee).toBeLessThanOrEqual(20000)
  })

  it('mengabaikan dusun tak dikenal dan fallback ke tarif dasar', () => {
    expect(calculateDusunShipping(['Mlesen', 'Glagahmalang'], cfg).shippingFee).toBe(6000)
    expect(calculateDusunShipping([], cfg).shippingFee).toBe(6000)
    expect(calculateDusunShipping([null, undefined, ''], cfg).dusunCount).toBe(0)
  })

  it('memakai default baru 4.000 per padukuhan dan 100% komisi kurir tanpa potongan kas dari ongkir', () => {
    const oneDusun = calculateDusunShipping(['Jlapan'], null)
    expect(oneDusun.shippingFee).toBe(4000)
    expect(oneDusun.courierCommissionAmount).toBe(4000)
    expect(oneDusun.kalurahanFeeAmount).toBe(0)

    const twoDusun = calculateDusunShipping(['Jlapan', 'Watupecah'], null)
    expect(twoDusun.shippingFee).toBe(8000)
    expect(twoDusun.courierCommissionAmount).toBe(8000)
    expect(twoDusun.kalurahanFeeAmount).toBe(0)
  })
})

describe('koordinat dusun resmi', () => {
  it('setiap dusun resmi menghasilkan koordinat valid', () => {
    for (const d of PONDOKREJO_DUSUNS) {
      const pt = resolveLocationPoint({ dusun: d.name })
      expect(pt).not.toBeNull()
      expect(typeof pt!.lat).toBe('number')
      expect(typeof pt!.lng).toBe('number')
    }
  })
})