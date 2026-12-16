import { describe, expect, it } from 'vitest'
import { sanitizeActivityMetadata } from '@/lib/activityLogger'

describe('sanitizeActivityMetadata', () => {
  it('redacts sensitive fields like pin, token, secret, and password', () => {
    const cleaned = sanitizeActivityMetadata({
      adminPin: '12341',
      fonnteToken: 'secret-token',
      qrisStaticPayload: '000201...',
      orderNumber: 'ORD-123',
      shippingFee: 6000,
    })

    expect(cleaned).toEqual({
      adminPin: '[REDACTED]',
      fonnteToken: '[REDACTED]',
      qrisStaticPayload: '[REDACTED]',
      orderNumber: 'ORD-123',
      shippingFee: 6000,
    })
  })
})
