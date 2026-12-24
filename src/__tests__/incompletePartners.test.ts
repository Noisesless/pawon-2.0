import { describe, expect, it } from 'vitest'
import { findIncompletePartners } from '@/lib/incompletePartners'

describe('findIncompletePartners', () => {
  it('detects missing phone, dusun, address, and GPS for couriers and vendors', () => {
    const res = findIncompletePartners(
      [
        {
          _id: 'v1',
          name: 'Toko Lengkap',
          phone: '08123456789',
          dusun: 'Jlapan',
          address: 'RT 01 RW 02 Jlapan Pondokrejo',
          latitude: -7.67,
          longitude: 110.31,
        },
        {
          _id: 'v2',
          name: 'Toko Kurang GPS',
          phone: '08123456788',
          dusun: 'Dukuh',
          address: 'RT 03 Dukuh',
          latitude: null,
          longitude: null,
        },
      ],
      [
        {
          _id: 'c1',
          name: 'Kurir Kosong',
          phone: '',
          dusun: '  ',
          address: '',
          latitude: 0,
          longitude: 0,
        },
      ]
    )

    expect(res.total).toBe(2)
    expect(res.couriers).toEqual([
      {
        id: 'c1',
        role: 'courier',
        name: 'Kurir Kosong',
        phone: '',
        missing: ['No. WA', 'Padukuhan', 'Alamat', 'Titik GPS'],
      },
    ])
    expect(res.vendors).toEqual([
      {
        id: 'v2',
        role: 'vendor',
        name: 'Toko Kurang GPS',
        phone: '08123456788',
        missing: ['Titik GPS'],
      },
    ])
  })

  it('returns zero when all partners are complete', () => {
    const res = findIncompletePartners(
      [
        {
          _id: 'v1',
          name: 'Warung Maju',
          phone: '628123456789',
          dusun: 'Banjarharjo',
          address: 'Banjarharjo RT 01',
          latitude: -7.66,
          longitude: 110.3,
        },
      ],
      []
    )
    expect(res.total).toBe(0)
    expect(res.couriers).toHaveLength(0)
    expect(res.vendors).toHaveLength(0)
  })
})
