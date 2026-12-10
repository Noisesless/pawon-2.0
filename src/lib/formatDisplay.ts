const UPPERCASE_TOKENS = new Set([
  'UMKM',
  'RT',
  'RW',
  'BBQ',
  'COD',
  'MIX',
  'WA',
  'AC',
  'TV',
  'HP',
  'ATK',
  'LED',
  'USB',
  'LPG',
  'DIY',
  'PAWON',
])

const LOWERCASE_CONNECTORS = new Set([
  'di',
  'ke',
  'dari',
  'dan',
  'atau',
  'untuk',
  'dengan',
  'yang',
  'dalam',
])

const EMOJI_PATTERN = /[\p{Extended_Pictographic}\u2600-\u27BF\uFE0F\u200D]/gu
const BULLET_PREFIX_PATTERN = /^(?:[☑️✅✔️•\-*]+|[\p{Extended_Pictographic}\u2600-\u27BF\uFE0F]+)\s+/u

/**
 * Normalizes a phone string into Indonesian WhatsApp `62...` digits (client-safe).
 */
export function formatWhatsAppNumber(phone?: string | null): string {
  const clean = (phone || '').replace(/\D/g, '')
  if (!clean) return ''
  if (clean.startsWith('0')) return '62' + clean.slice(1)
  if (clean.startsWith('8')) return '62' + clean
  return clean
}

/**
 * Removes raw Unicode emojis and variation selectors while preserving newlines.
 */
export function stripRawEmojis(text?: string | null): string {
  if (!text) return ''
  return text
    .replace(EMOJI_PATTERN, '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]{2,}/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function capitalizeWordPart(part: string, isFirstWord: boolean): string {
  if (!part) return part
  const upper = part.toUpperCase()
  if (UPPERCASE_TOKENS.has(upper)) return upper
  if (upper === 'BUMKAL') return 'BUMKal'

  const lower = part.toLowerCase()
  if (!isFirstWord && LOWERCASE_CONNECTORS.has(lower)) {
    return lower
  }

  return lower.charAt(0).toUpperCase() + lower.slice(1)
}

function formatToken(token: string, isFirstWord: boolean): string {
  // Handle leading/trailing punctuation such as (DADA+SAUS), commas, dots
  const match = token.match(/^([^A-Za-z0-9]*)([A-Za-z0-9''-]+)([^A-Za-z0-9]*)$/)
  if (!match) return token
  const [, prefix, core, suffix] = match

  // Handle hyphenated or apostrophe-joined subparts (B'FOOD -> B'Food, Enting-Enting -> Enting-Enting)
  const formattedCore = core
    .split(/(['-])/)
    .map((segment, idx) => {
      if (segment === "'" || segment === '-') return segment
      return capitalizeWordPart(segment, isFirstWord && idx === 0)
    })
    .join('')

  return `${prefix}${formattedCore}${suffix}`
}

/**
 * Normalizes messy ALL CAPS / all-lowercase vendor, product, or service titles into clean Title Case.
 */
export function formatDisplayTitle(raw?: string | null): string {
  const cleaned = stripRawEmojis(raw).replace(/\s+/g, ' ').trim()
  if (!cleaned) return ''

  const words = cleaned.split(' ')
  return words.map((w, idx) => formatToken(w, idx === 0)).join(' ')
}

/**
 * Normalizes messy Indonesian village addresses (fixes glued tokens, newlines, rt/rw casing).
 */
export function formatDisplayAddress(raw?: string | null): string {
  const stripped = stripRawEmojis(raw)
  if (!stripped) return ''

  const normalized = stripped
    .replace(/\n+/g, ', ')
    .replace(/([0-9])([A-Za-z])/g, '$1 $2')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\b(rt|rw)(\d)/gi, '$1 $2')
    .replace(/,\s*/g, ', ')
    .replace(/\/\s+/g, '/')
    .replace(/(?:,\s*){2,}/g, ', ')
    .replace(/\s+/g, ' ')
    .trim()

  return normalized
    .split(' ')
    .map((word, idx) => {
      if (word.includes('/')) {
        return word
          .split('/')
          .map((part) => formatToken(part, idx === 0))
          .join('/')
      }
      return formatToken(word, idx === 0)
    })
    .join(' ')
    .replace(/\bNo\.\s*/gi, 'No. ')
    .replace(/\bJl\.\s*/gi, 'Jl. ')
    .trim()
}

function capitalizeSentenceIfLowercase(line: string): string {
  if (!line) return ''
  const letters = line.replace(/[^A-Za-z]/g, '')
  if (letters && letters === letters.toLowerCase()) {
    return line.charAt(0).toUpperCase() + line.slice(1)
  }
  return line
}

export interface ParsedDescription {
  bullets: string[]
  paragraphs: string[]
}

/**
 * Separates bullet/checklist descriptions from regular prose paragraphs while stripping raw emojis.
 */
export function parseStructuredDescription(raw?: string | null): ParsedDescription {
  if (!raw) return { bullets: [], paragraphs: [] }

  const rawLines = raw.replace(/\r\n/g, '\n').split('\n')
  const bullets: string[] = []
  const paragraphs: string[] = []

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim()
    if (!trimmed) continue

    const isBullet = BULLET_PREFIX_PATTERN.test(trimmed)
    const cleanLine = stripRawEmojis(trimmed.replace(/^[-*•]+\s*/, ''))
    if (!cleanLine) continue

    if (isBullet) {
      bullets.push(formatDisplayTitle(cleanLine))
    } else {
      paragraphs.push(capitalizeSentenceIfLowercase(cleanLine))
    }
  }

  return { bullets, paragraphs }
}

/**
 * Formats free-form product/service descriptions without raw emojis and with readable line breaks.
 */
export function formatDescriptionText(raw?: string | null): string {
  const { bullets, paragraphs } = parseStructuredDescription(raw)
  const combined = [...paragraphs, ...bullets]
  return combined.join('\n').trim()
}

export interface ValidatedCustomerDetails {
  name: string
  phone: string
  normalizedPhone: string
  address: string
}

/**
 * Validates and trims buyer/customer details for checkout and service booking.
 */
export function validateCustomerDetails(input: {
  name?: string | null
  phone?: string | null
  address?: string | null
}):
  | { valid: true; data: ValidatedCustomerDetails }
  | { valid: false; error: string } {
  const cleanName = (input.name || '').trim()
  const rawPhone = (input.phone || '').trim()
  const cleanAddress = (input.address || '').trim()

  if (cleanName.length < 2) {
    return {
      valid: false,
      error: 'Nama lengkap minimal 2 huruf dan tidak boleh hanya spasi.',
    }
  }

  const phoneDigits = rawPhone.replace(/\D/g, '')
  if (phoneDigits.length < 9 || phoneDigits.length > 15) {
    return {
      valid: false,
      error: 'Nomor WhatsApp harus berisi 9-15 digit angka yang valid (contoh: 081234567890).',
    }
  }

  if (cleanAddress.length < 5) {
    return {
      valid: false,
      error: 'Alamat dan patokan rumah wajib diisi lengkap (minimal 5 karakter).',
    }
  }

  return {
    valid: true,
    data: {
      name: cleanName,
      phone: rawPhone,
      normalizedPhone: formatWhatsAppNumber(rawPhone),
      address: cleanAddress,
    },
  }
}
