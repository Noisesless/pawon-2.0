import { describe, it, expect } from 'vitest'
import {
  formatWhatsAppNumber,
  stripRawEmojis,
  formatDisplayTitle,
  formatDisplayAddress,
  parseStructuredDescription,
  formatDescriptionText,
  validateCustomerDetails,
} from '@/lib/formatDisplay'

describe('formatDisplay utilities', () => {
  it('normalizes phone numbers to 62 prefix for wa.me links', () => {
    expect(formatWhatsAppNumber('081939823606')).toBe('6281939823606')
    expect(formatWhatsAppNumber('6281227755667')).toBe('6281227755667')
    expect(formatWhatsAppNumber('857-0264-4203')).toBe('6285702644203')
    expect(formatWhatsAppNumber('')).toBe('')
  })

  it('normalizes ALL CAPS and mixed/lowercase store & product names safely', () => {
    expect(formatDisplayTitle('JAJAJAN NUMANI')).toBe('Jajajan Numani')
    expect(formatDisplayTitle('KEDAI JAJANAN HITS')).toBe('Kedai Jajanan Hits')
    expect(formatDisplayTitle("B'FOOD PERKEDEL & KROKET KUE LUMPUR")).toBe(
      "B'Food Perkedel & Kroket Kue Lumpur"
    )
    expect(formatDisplayTitle('Raziq bakery')).toBe('Raziq Bakery')
    expect(formatDisplayTitle('Kedai assyifa')).toBe('Kedai Assyifa')
    expect(formatDisplayTitle('NASI GORENG')).toBe('Nasi Goreng')
    expect(formatDisplayTitle('Nikmati Kuliner Khas Kalurahan Pondokrejo! 🍲')).toBe(
      'Nikmati Kuliner Khas Kalurahan Pondokrejo!'
    )
    expect(formatDisplayTitle('Anyaman Bambu Tradisional 🎋')).toBe(
      'Anyaman Bambu Tradisional'
    )
  })

  it('formats messy RT/RW and glued village addresses consistently', () => {
    expect(
      formatDisplayAddress('Ngentak rt 4 rw 2 pondokrejo tempel sleman')
    ).toBe('Ngentak RT 4 RW 2 Pondokrejo Tempel Sleman')

    expect(
      formatDisplayAddress('Banjarharjo RT/RW 003/015PondokrejoTempel Sleman')
    ).toBe('Banjarharjo RT/RW 003/015 Pondokrejo Tempel Sleman')

    expect(
      formatDisplayAddress('Jlapan rt 06 rw13 pondokrejo,tempel,sleman')
    ).toBe('Jlapan RT 06 RW 13 Pondokrejo, Tempel, Sleman')

    expect(
      formatDisplayAddress('Banjarharjo Rt03/Rw015 Pondokrejo Tempel Sleman')
    ).toBe('Banjarharjo RT 03/RW 015 Pondokrejo Tempel Sleman')

    expect(
      formatDisplayAddress('RT 03 RW 14 banjar harjo \r\nPondok rejo tempel sleman')
    ).toBe('RT 03 RW 14 Banjar Harjo, Pondok Rejo Tempel Sleman')
  })

  it('strips raw emojis cleanly without corrupting currency or numbers', () => {
    expect(
      stripRawEmojis('💰 HARGA: Rp20.000 / 10 BUTIR\n📦 Bisa COD 😊')
    ).toBe('HARGA: Rp20.000 / 10 BUTIR\nBisa COD')
  })

  it('extracts checklist items from vendor descriptions like JAJAJAN NUMANI', () => {
    const parsed = parseStructuredDescription(
      '☑️ Ayam Goreng\n☑️ Ayam Bakar\n☑️ Lele Goreng \n☑️ Lele Bakar '
    )
    expect(parsed.bullets).toEqual([
      'Ayam Goreng',
      'Ayam Bakar',
      'Lele Goreng',
      'Lele Bakar',
    ])
    expect(parsed.paragraphs).toEqual([])
  })

  it('capitalizes all-lowercase multi-line product descriptions cleanly', () => {
    expect(
      formatDescriptionText(
        'masakan lokal bebek organik\nterdiri dari 6 pcs daging bebek\ntahan 3 hari dalam kulkas 1 hari suhu ruangan'
      )
    ).toBe(
      'Masakan lokal bebek organik\nTerdiri dari 6 pcs daging bebek\nTahan 3 hari dalam kulkas 1 hari suhu ruangan'
    )
  })

  it('rejects whitespace-only names/addresses or invalid short phone numbers', () => {
    expect(
      validateCustomerDetails({ name: '   ', phone: '08123456789', address: 'Jlapan RT 01' })
        .valid
    ).toBe(false)
    expect(
      validateCustomerDetails({ name: 'Slamet', phone: '123', address: 'Jlapan RT 01' }).valid
    ).toBe(false)
    expect(
      validateCustomerDetails({ name: 'Slamet', phone: '08123456789', address: '   ' }).valid
    ).toBe(false)

    const ok = validateCustomerDetails({
      name: '  Pak Slamet  ',
      phone: '0812-3456-7890',
      address: '  Dusun Jlapan RT 01 RW 02  ',
    })
    expect(ok.valid).toBe(true)
    if (ok.valid) {
      expect(ok.data.name).toBe('Pak Slamet')
      expect(ok.data.normalizedPhone).toBe('6281234567890')
      expect(ok.data.address).toBe('Dusun Jlapan RT 01 RW 02')
    }
  })
})
