/**
 * CSV helpers with spreadsheet formula-injection protection (OWASP "CSV injection"):
 * a cell starting with =, +, -, @, tab or carriage return is prefixed with a single
 * quote so Excel/Sheets treat it as text, then every cell is quoted.
 */
const FORMULA_START = /^[=+\-@\t\r]/

export function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? '' : String(value)
  if (FORMULA_START.test(s)) s = `'${s}`
  return `"${s.replace(/"/g, '""')}"`
}

/** Serialise rows to CSV. Columns come from the union of keys, in first-seen order. */
export function toCsv(rows: ReadonlyArray<Record<string, unknown>>): string {
  if (!rows.length) return ''
  const headers: string[] = []
  for (const row of rows) for (const k of Object.keys(row)) if (!headers.includes(k)) headers.push(k)
  const lines = [headers.map(csvCell).join(','), ...rows.map((r) => headers.map((h) => csvCell(r[h])).join(','))]
  return lines.join('\r\n')
}

/** Trigger a browser download of rows as `<name>.csv`. */
export function downloadCsv(name: string, rows: ReadonlyArray<Record<string, unknown>>) {
  if (!rows.length) return
  // BOM so Excel opens UTF-8 (e.g. currency symbols, Bangla text) correctly.
  const blob = new Blob(['﻿', toCsv(rows)], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement('a'), { href: url, download: `${name}.csv` })
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
