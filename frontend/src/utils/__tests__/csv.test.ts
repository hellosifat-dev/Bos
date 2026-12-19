import { describe, expect, it } from 'vitest'
import { csvCell, toCsv } from '../csv'

describe('csvCell', () => {
  it('quotes every cell and doubles embedded quotes', () => {
    expect(csvCell('plain')).toBe('"plain"')
    expect(csvCell('say "hi"')).toBe('"say ""hi"""')
    expect(csvCell('a,b\nc')).toBe('"a,b\nc"')
  })

  it('renders null and undefined as empty cells and numbers as text', () => {
    expect(csvCell(null)).toBe('""')
    expect(csvCell(undefined)).toBe('""')
    expect(csvCell(12.5)).toBe('"12.5"')
  })

  it.each(['=SUM(A1:A9)', '+1+1', '-2+3', '@cmd', '\tTAB', '\rCR', '=HYPERLINK("http://x")'])(
    'neutralises formula-like value %j with a leading quote',
    (value) => {
      const cell = csvCell(value)
      expect(cell.startsWith(`"'`)).toBe(true)
      expect(cell).toBe(`"'${value.replace(/"/g, '""')}"`)
    },
  )

  it('leaves ordinary text that merely contains those characters alone', () => {
    expect(csvCell('a=b')).toBe('"a=b"')
    expect(csvCell('user@example.com')).toBe('"user@example.com"')
  })

  it('also neutralises negative numbers passed as strings (safe for spreadsheets: stays text)', () => {
    expect(csvCell('-15')).toBe(`"'-15"`)
  })
})

describe('toCsv', () => {
  it('returns an empty string for no rows', () => {
    expect(toCsv([])).toBe('')
  })

  it('uses the union of keys as headers in first-seen order, joined with CRLF', () => {
    const csv = toCsv([{ code: '1000', name: 'Cash' }, { code: '4000', amount: 5 }])
    expect(csv.split('\r\n')).toEqual([
      '"code","name","amount"',
      '"1000","Cash",""',
      '"4000","","5"',
    ])
  })

  it('neutralises injected formulas inside rows', () => {
    const csv = toCsv([{ account: '=1+2', payee: '@evil' }])
    expect(csv).toBe(`"account","payee"\r\n"'=1+2","'@evil"`)
  })
})
