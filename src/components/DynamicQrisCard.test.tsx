import { describe, it, expect, vi, afterEach } from 'vitest'
import '@testing-library/jest-dom/vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import DynamicQrisCard, {
  resolveQrSaveStrategy,
  dataUrlToPngFile,
} from './DynamicQrisCard'

const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

const IOS_SAFARI_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
const ANDROID_CHROME_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36'

describe('DynamicQrisCard helpers', () => {
  it('resolves save strategy accurately per mobile platform and WebView', () => {
    expect(
      resolveQrSaveStrategy({ userAgent: IOS_SAFARI_UA, canShareFiles: true })
    ).toBe('ios-share')

    expect(
      resolveQrSaveStrategy({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15',
        platform: 'MacIntel',
        maxTouchPoints: 5,
        canShareFiles: true,
      })
    ).toBe('ios-share')

    expect(
      resolveQrSaveStrategy({
        userAgent: `${IOS_SAFARI_UA} WhatsApp/2.24`,
        canShareFiles: false,
      })
    ).toBe('inapp-longpress')

    expect(
      resolveQrSaveStrategy({
        userAgent:
          'Mozilla/5.0 (Linux; Android 13; wv) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36 WhatsApp/2.24',
        canShareFiles: false,
      })
    ).toBe('inapp-longpress')

    expect(
      resolveQrSaveStrategy({ userAgent: ANDROID_CHROME_UA, canShareFiles: true })
    ).toBe('blob-download')

    expect(
      resolveQrSaveStrategy({
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/125.0.0.0',
        canShareFiles: false,
      })
    ).toBe('blob-download')
  })

  it('converts valid PNG data URL to File and rejects invalid URLs', () => {
    const file = dataUrlToPngFile(TINY_PNG_DATA_URL, 'QRIS-PAWON-Rp25000.png')
    expect(file).toBeInstanceOf(File)
    expect(file?.name).toBe('QRIS-PAWON-Rp25000.png')
    expect(file?.type).toBe('image/png')
    expect((file?.size ?? 0) > 0).toBe(true)

    expect(dataUrlToPngFile('invalid-data', 'bad.png')).toBeNull()
    expect(dataUrlToPngFile('data:image/jpeg;base64,AAAA', 'bad.jpg')).toBeNull()
  })
})

describe('DynamicQrisCard iOS save interaction', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('calls navigator.share strictly with { files } (no title/text) on iOS and avoids false Tersimpan on AbortError', async () => {
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(IOS_SAFARI_UA)

    const canShareMock = vi.fn(() => true)
    const shareMock = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new DOMException('Share cancelled', 'AbortError'))

    Object.defineProperty(window.navigator, 'canShare', {
      configurable: true,
      value: canShareMock,
    })
    Object.defineProperty(window.navigator, 'share', {
      configurable: true,
      value: shareMock,
    })

    const fakeCtx = {
      fillStyle: '',
      font: '',
      textAlign: 'center',
      imageSmoothingEnabled: true,
      scale: vi.fn(),
      fill: vi.fn(),
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      fillText: vi.fn(),
      drawImage: vi.fn(),
    }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      fakeCtx as unknown as CanvasRenderingContext2D
    )
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(TINY_PNG_DATA_URL)

    render(<DynamicQrisCard amount={25000} orderNumber="ORD-TEST123" />)

    const saveBtn = await screen.findByRole('button', { name: /Simpan QR ke Foto/i })
    fireEvent.click(saveBtn)

    await waitFor(() => {
      expect(shareMock).toHaveBeenCalledTimes(1)
    })

    const payload = shareMock.mock.calls[0][0]
    expect(Object.keys(payload)).toEqual(['files'])
    expect(payload.files).toHaveLength(1)
    expect(payload.files[0]).toBeInstanceOf(File)
    expect(payload.files[0].name).toBe('QRIS-PAWON-ORD-TEST123-Rp25000.png')
    expect(await screen.findByText('Tersimpan')).toBeInTheDocument()

    // Second click rejects with AbortError -> must NOT show Tersimpan
    cleanup()
    render(<DynamicQrisCard amount={30000} orderNumber="ORD-ABORT1" />)
    const abortBtn = await screen.findByRole('button', { name: /Simpan QR ke Foto/i })
    fireEvent.click(abortBtn)

    await waitFor(() => {
      expect(shareMock).toHaveBeenCalledTimes(2)
    })
    expect(screen.queryByText('Tersimpan')).not.toBeInTheDocument()
  })
})
