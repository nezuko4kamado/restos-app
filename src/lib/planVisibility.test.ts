import { describe, expect, it } from 'vitest'
import {
  hiddenCountsFromTotals,
  invoiceRecencyMs,
  productRecencyMs,
  selectVisibleInvoices,
  selectVisibleProducts,
} from './planVisibility'

describe('plan visibility ranking', () => {
  it('keeps the N most recently updated or used products', () => {
    const products = [
      { id: 'old', updated_at: '2026-01-01T00:00:00Z', created_at: '2026-01-01T00:00:00Z' },
      { id: 'used', updated_at: '2026-02-01T00:00:00Z', last_price_change: '2026-06-01T00:00:00Z', created_at: '2026-01-02T00:00:00Z' },
      { id: 'fresh', updated_at: '2026-05-01T00:00:00Z', created_at: '2026-05-01T00:00:00Z' },
    ]

    expect(selectVisibleProducts(products, 2).map((product) => product.id)).toEqual(['used', 'fresh'])
  })

  it('does not hide products on unlimited plans', () => {
    const products = [
      { id: 'a', updated_at: '2026-01-01T00:00:00Z' },
      { id: 'b', updated_at: '2026-02-01T00:00:00Z' },
    ]
    expect(selectVisibleProducts(products, -1)).toHaveLength(2)
  })

  it('keeps the N most recent invoices', () => {
    const invoices = [
      { id: 'jan', created_at: '2026-01-10T00:00:00Z', date: '2026-01-10' },
      { id: 'mar', created_at: '2026-03-10T00:00:00Z', date: '2026-03-10' },
      { id: 'feb', created_at: '2026-02-10T00:00:00Z', date: '2026-02-10' },
    ]
    expect(selectVisibleInvoices(invoices, 2).map((invoice) => invoice.id)).toEqual(['mar', 'feb'])
  })

  it('counts hidden overflow from plan limits', () => {
    expect(hiddenCountsFromTotals(420, 25, 300, 20)).toEqual({
      products_visible: 300,
      products_hidden: 120,
      invoices_visible: 20,
      invoices_hidden: 5,
    })
  })

  it('never hides items for unlimited limits', () => {
    expect(hiddenCountsFromTotals(504, 147, -1, -1)).toEqual({
      products_visible: 504,
      products_hidden: 0,
      invoices_visible: 147,
      invoices_hidden: 0,
    })
  })

  it('uses last_price_change as product usage recency', () => {
    expect(productRecencyMs({
      id: 'p1',
      updated_at: '2026-01-01T00:00:00Z',
      last_price_change: '2026-04-01T00:00:00Z',
    })).toBe(Date.parse('2026-04-01T00:00:00Z'))
    expect(invoiceRecencyMs({
      id: 'i1',
      created_at: '2026-03-01T00:00:00Z',
      date: '2026-02-01',
    })).toBe(Date.parse('2026-03-01T00:00:00Z'))
  })
})
