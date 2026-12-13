/**
 * Penyaring daftar untuk panel admin.
 *
 * Dipakai bersama oleh beberapa tab agar perilakunya identik: kata kunci
 * dicocokkan case-insensitive terhadap field mana pun yang diminta, dan
 * kueri kosong berarti "tampilkan semua".
 */
export function matchQuery<T>(
  rows: T[],
  query: string,
  fieldsOf: (row: T) => Array<string | null | undefined>
): T[] {
  const q = query.trim().toLowerCase()
  if (!q) return rows
  return rows.filter((row) =>
    fieldsOf(row).some((value) => String(value ?? '').toLowerCase().includes(q))
  )
}