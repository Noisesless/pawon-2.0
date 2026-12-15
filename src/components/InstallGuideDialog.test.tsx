import { describe, it, expect, vi, afterEach } from 'vitest'
import '@testing-library/jest-dom/vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import React from 'react'
import InstallGuideDialog from './InstallGuideDialog'

describe('InstallGuideDialog', () => {
  const originalMatchMedia = window.matchMedia

  afterEach(() => {
    window.matchMedia = originalMatchMedia
  })

  it('menampilkan kartu panduan di mobile browser dan membuka modal panduan saat diklik', () => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    })

    render(<InstallGuideDialog variant="card" hideWhenStandalone />)

    const trigger = screen.getByRole('button', { name: /Cara Pasang Aplikasi PAWON/i })
    expect(trigger).toBeInTheDocument()

    fireEvent.click(trigger)
    expect(screen.getByRole('dialog', { name: 'Cara memasang aplikasi PAWON' })).toBeInTheDocument()
    expect(screen.getAllByText(/Tambah ke Layar Utama/i).length).toBeGreaterThanOrEqual(1)
  })

  it('tersembunyi otomatis ketika dibuka di dalam mode PWA standalone', () => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query === '(display-mode: standalone)',
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    })

    render(<InstallGuideDialog variant="card" hideWhenStandalone />)
    expect(screen.queryByRole('button', { name: /Cara Pasang Aplikasi PAWON/i })).not.toBeInTheDocument()
  })
})
