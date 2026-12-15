import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import '@testing-library/jest-dom/vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import React from 'react'
import PwaInstallToast from './PwaInstallToast'

let mockPathname = '/'

vi.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
}))

describe('PwaInstallToast', () => {
  const originalUa = navigator.userAgent
  const originalMatchMedia = window.matchMedia
  const storageMap = new Map<string, string>()

  beforeEach(() => {
    storageMap.clear()
    mockPathname = '/'
    const memoryStorage: Storage = {
      get length() {
        return storageMap.size
      },
      clear: () => storageMap.clear(),
      getItem: (key: string) => storageMap.get(key) ?? null,
      key: (index: number) => Array.from(storageMap.keys())[index] ?? null,
      removeItem: (key: string) => {
        storageMap.delete(key)
      },
      setItem: (key: string, value: string) => {
        storageMap.set(key, String(value))
      },
    }
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      writable: true,
      value: memoryStorage,
    })
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      writable: true,
      value: memoryStorage,
    })
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    })
  })

  afterEach(() => {
    Object.defineProperty(navigator, 'userAgent', {
      writable: true,
      configurable: true,
      value: originalUa,
    })
    window.matchMedia = originalMatchMedia
  })

  it('menampilkan tombol tutup (X) pada iOS Safari dan menyimpannya saat ditutup', async () => {
    Object.defineProperty(navigator, 'userAgent', {
      writable: true,
      configurable: true,
      value:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    })

    render(<PwaInstallToast />)

    const closeBtn = await screen.findByRole('button', { name: 'Tutup ajakan instal aplikasi' })
    expect(closeBtn).toBeInTheDocument()

    fireEvent.click(closeBtn)

    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Pasang aplikasi PAWON' })).not.toBeInTheDocument()
    })
    expect(Number(localStorage.getItem('pawon_pwa_toast_dismissed_until') || '0')).toBeGreaterThan(Date.now())
  })

  it('menyembunyikan toast sepenuhnya di rute keranjang dan checkout agar tombol belanja tidak terhalang', async () => {
    Object.defineProperty(navigator, 'userAgent', {
      writable: true,
      configurable: true,
      value:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    })

    mockPathname = '/cart'
    const { rerender } = render(<PwaInstallToast />)
    expect(screen.queryByRole('region', { name: 'Pasang aplikasi PAWON' })).not.toBeInTheDocument()

    mockPathname = '/mobile/checkout'
    rerender(<PwaInstallToast />)
    expect(screen.queryByRole('region', { name: 'Pasang aplikasi PAWON' })).not.toBeInTheDocument()
  })

  it('menampilkan tombol tutup (X) saat beforeinstallprompt terpicu di Android', async () => {
    Object.defineProperty(navigator, 'userAgent', {
      writable: true,
      configurable: true,
      value:
        'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
    })

    render(<PwaInstallToast />)

    const promptEvent = new Event('beforeinstallprompt') as Event & {
      prompt: () => Promise<void>
      userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
    }
    promptEvent.prompt = vi.fn().mockResolvedValue(undefined)
    promptEvent.userChoice = Promise.resolve({ outcome: 'dismissed' })
    window.dispatchEvent(promptEvent)

    const closeBtn = await screen.findByRole('button', { name: 'Tutup ajakan instal aplikasi' })
    expect(closeBtn).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Instal Sekarang' })).toBeInTheDocument()

    fireEvent.click(closeBtn)
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Pasang aplikasi PAWON' })).not.toBeInTheDocument()
    })
  })
})
