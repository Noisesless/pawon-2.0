import { describe, it, expect } from 'vitest'
import {
  resolveDusunName,
  resolveLocationPoint,
  calculateDusunShipping,
  detectOutsidePondokrejoAddress,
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

  it('memakai default 6.000 per padukuhan (4.000 kurir + 2.000 kas kalurahan)', () => {
    const oneDusun = calculateDusunShipping(['Jlapan'], null)
    expect(oneDusun.shippingFee).toBe(6000)
    expect(oneDusun.courierCommissionAmount).toBe(4000)
    expect(oneDusun.kalurahanFeeAmount).toBe(2000)

    const twoDusun = calculateDusunShipping(['Jlapan', 'Watupecah'], null)
    expect(twoDusun.shippingFee).toBe(12000)
    expect(twoDusun.courierCommissionAmount).toBe(10000)
    expect(twoDusun.kalurahanFeeAmount).toBe(2000)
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

describe('jarak penjual ke pembeli pada calculateDusunShipping', () => {
  const prodCfg = {
    defaultShippingFee: 6000,
    courierCommissionAmount: 4000,
    kalurahanFeeAmount: 2000,
    shippingBaseKm: 1.5,
    shippingExtraFeePerKm: 2000,
    shippingMaxFee: 15000,
  }
  const kedaiJajananHits = { lat: -7.670623, lng: 110.308533 }

  it('pembeli dekat (< 1,5 km) tetap Rp6.000', () => {
    const res = calculateDusunShipping(['Glagahombo'], prodCfg, {
      vendorPoints: [kedaiJajananHits],
      destinationPoint: { lat: -7.66948, lng: 110.30856 },
      isDistanceShippingEnabled: true,
    })
    expect(res.shippingFee).toBe(6000)
    expect(res.courierCommissionAmount).toBe(4000)
    expect(res.kalurahanFeeAmount).toBe(2000)
    expect(res.distanceSurcharge).toBe(0)
  })

  it('pembeli ~3 km menambah ongkir jarak dan seluruh tambahan masuk upah kurir', () => {
    const res = calculateDusunShipping(['Glagahombo'], prodCfg, {
      vendorPoints: [kedaiJajananHits],
      destinationPoint: { lat: -7.6915, lng: 110.308533 },
      isDistanceShippingEnabled: true,
    })
    expect(res.spreadKm).toBeGreaterThan(2.9)
    expect(res.spreadKm).toBeLessThan(3.2)
    expect(res.distanceSurcharge).toBe(3500)
    expect(res.shippingFee).toBe(9500)
    expect(res.courierCommissionAmount).toBe(7500)
    expect(res.kalurahanFeeAmount).toBe(2000)
  })

  it('pembeli ~5,1 km (luar desa) menghitung tambahan jarak dan tidak mentok Rp6.000', () => {
    const res = calculateDusunShipping(['Glagahombo'], prodCfg, {
      vendorPoints: [kedaiJajananHits],
      destinationPoint: { lat: -7.706, lng: 110.308533 },
      isDistanceShippingEnabled: true,
    })
    expect(res.spreadKm).toBeGreaterThan(5.0)
    expect(res.distanceSurcharge).toBe(7500)
    expect(res.shippingFee).toBe(13500)
    expect(res.courierCommissionAmount).toBe(11500)
    expect(res.kalurahanFeeAmount).toBe(2000)
  })

  it('pembeli > 6 km menghormati plafon Rp15.000', () => {
    const res = calculateDusunShipping(['Glagahombo'], prodCfg, {
      vendorPoints: [kedaiJajananHits],
      destinationPoint: { lat: -7.72, lng: 110.308533 },
      isDistanceShippingEnabled: true,
    })
    expect(res.spreadKm).toBeGreaterThan(6.5)
    expect(res.shippingFee).toBe(15000)
    expect(res.courierCommissionAmount).toBe(13000)
    expect(res.kalurahanFeeAmount).toBe(2000)
  })

  it('jika mode jarak OFF, mengabaikan titik GPS pembeli dan tetap Rp6.000', () => {
    const res = calculateDusunShipping(['Glagahombo'], prodCfg, {
      vendorPoints: [kedaiJajananHits],
      destinationPoint: { lat: -7.706, lng: 110.308533 },
      isDistanceShippingEnabled: false,
    })
    expect(res.shippingFee).toBe(6000)
    expect(res.distanceSurcharge).toBe(0)
    expect(res.spreadKm).toBe(0)
  })

  it('order multi-toko (2 padukuhan) memakai nilai terbesar antara jarak antar-penjual & penjual->pembeli', () => {
    const res = calculateDusunShipping(['Banjarharjo', 'Glagahombo'], prodCfg, {
      vendorPoints: [
        { lat: -7.66388, lng: 110.30827 },
        kedaiJajananHits,
      ],
      destinationPoint: { lat: -7.66948, lng: 110.30856 },
      isDistanceShippingEnabled: true,
    })
    expect(res.dusunCount).toBe(2)
    expect(res.shippingFee).toBeGreaterThanOrEqual(12000)
  })

  it('menghormati perubahan dinamis shippingBaseKm & shippingRoadFactor dari admin', () => {
    const dest = { lat: -7.6915, lng: 110.308533 } // ~2,32 km lurus
    const straight = calculateDusunShipping(
      ['Glagahombo'],
      { ...prodCfg, shippingBaseKm: 1.0, shippingRoadFactor: 1.0 },
      { vendorPoints: [kedaiJajananHits], destinationPoint: dest, isDistanceShippingEnabled: true }
    )
    const winding = calculateDusunShipping(
      ['Glagahombo'],
      { ...prodCfg, shippingBaseKm: 1.0, shippingRoadFactor: 1.6 },
      { vendorPoints: [kedaiJajananHits], destinationPoint: dest, isDistanceShippingEnabled: true }
    )
    expect(winding.spreadKm).toBeGreaterThan(straight.spreadKm)
    expect(winding.shippingFee).toBeGreaterThan(straight.shippingFee)
  })
})

describe('deteksi alamat luar Kalurahan Pondokrejo', () => {
  it('mendeteksi alamat desa/kecamatan tetangga tanpa pondokrejo', () => {
    expect(
      detectOutsidePondokrejoAddress('Krapyak x rt 05 rw 28 margoagung seyegan rumah cat biru')
    ).toBe(true)
    expect(
      detectOutsidePondokrejoAddress('Jambeyan Rt03/Rw07 Banyurejo Tempel')
    ).toBe(true)
    expect(
      detectOutsidePondokrejoAddress('Pisangan rt 03 rw 06 sumberrejo tempel sleman')
    ).toBe(true)
  })

  it('tidak memblokir alamat yang menyebut Pondokrejo atau padukuhan resmi', () => {
    expect(
      detectOutsidePondokrejoAddress('Kantor Kalurahan Pondokrejo, Tempel, Sleman')
    ).toBe(false)
    expect(
      detectOutsidePondokrejoAddress('Glagahombo RT 05 RW 17 dekat Margoagung')
    ).toBe(false)
    expect(
      detectOutsidePondokrejoAddress('Banjararjo RT 02 RW 01 rumah cat putih')
    ).toBe(false)
  })
})