export interface OperatingHoursConfig {
  isMaintenance?: boolean
  isOperatingHoursEnabled?: boolean
  operatingOpenHour?: number
  operatingCloseHour?: number
  operatingClosedMessage?: string | null
}

export interface OperatingStatus {
  isOpen: boolean
  reason: string | null
  openHour: number
  closeHour: number
}

function getJakartaTimeParts(now: Date): { hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now)

  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0') % 24
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0')
  return { hour, minute }
}

function formatHourLabel(hour: number): string {
  return `${String(Math.min(23, Math.max(0, Math.floor(hour)))).padStart(2, '0')}:00`
}

export function getStoreOperatingStatus(
  settings?: OperatingHoursConfig | null,
  now: Date = new Date()
): OperatingStatus {
  const openHour =
    typeof settings?.operatingOpenHour === 'number'
      ? Math.min(23, Math.max(0, Math.floor(settings.operatingOpenHour)))
      : 7
  const closeHour =
    typeof settings?.operatingCloseHour === 'number'
      ? Math.min(23, Math.max(0, Math.floor(settings.operatingCloseHour)))
      : 16

  if (settings?.isMaintenance) {
    return {
      isOpen: false,
      reason:
        settings.operatingClosedMessage?.trim() ||
        'PAWON sedang tutup sementara untuk pemeliharaan sistem.',
      openHour,
      closeHour,
    }
  }

  if (!settings?.isOperatingHoursEnabled) {
    return { isOpen: true, reason: null, openHour, closeHour }
  }

  const { hour, minute } = getJakartaTimeParts(now)
  const currentMinutes = hour * 60 + minute
  const openMinutes = openHour * 60
  const closeMinutes = closeHour * 60

  const isWithinHours =
    openHour === closeHour
      ? true
      : openHour < closeHour
        ? currentMinutes >= openMinutes && currentMinutes < closeMinutes
        : currentMinutes >= openMinutes || currentMinutes < closeMinutes

  if (!isWithinHours) {
    return {
      isOpen: false,
      reason:
        settings.operatingClosedMessage?.trim() ||
        `PAWON sedang tutup. Jam operasional layanan adalah ${formatHourLabel(openHour)} – ${formatHourLabel(closeHour)} WIB.`,
      openHour,
      closeHour,
    }
  }

  return { isOpen: true, reason: null, openHour, closeHour }
}
