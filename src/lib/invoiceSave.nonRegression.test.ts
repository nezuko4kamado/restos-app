import { beforeEach, describe, expect, it, vi } from 'vitest';
import { calculatePriceAlertsFromProducts } from './priceAlertService';
import type { Product } from '@/types';

const USER_ID = 'user-111';
const SUPPLIER_ID = 'sup-222';
const PRODUCT_ID = 'prod-333';

type QueryResult = { data?: unknown; error?: unknown; count?: number | null };

const insertCalls: Array<{ table: string; payload: unknown }> = [];
const updateCalls: Array<{ table: string; payload: unknown }> = [];

function createQuery(table: string, result: QueryResult) {
  const query: Record<string, unknown> = {};
  const chain = () => query;
  for (const method of ['select', 'eq', 'in', 'order', 'gte', 'lte', 'or', 'delete', 'upsert']) {
    query[method] = vi.fn(chain);
  }
  query.insert = vi.fn((payload: unknown) => {
    insertCalls.push({ table, payload });
    return query;
  });
  query.update = vi.fn((payload: unknown) => {
    updateCalls.push({ table, payload });
    return query;
  });
  query.single = vi.fn(async () => result);
  query.then = (resolve: (value: QueryResult) => unknown, reject?: (reason: unknown) => unknown) =>
    Promise.resolve(result).then(resolve, reject);
  return query;
}

const tableResults: Record<string, QueryResult> = {};

vi.mock('./supabase', () => ({
  isSupabaseConfigured: () => true,
  getCurrentUser: async () => ({ id: USER_ID }),
  supabase: {
    auth: {
      getUser: async () => ({ data: { user: { id: USER_ID } }, error: null }),
      getSession: async () => ({ data: { session: { access_token: 'jwt-token', user: { id: USER_ID } } }, error: null }),
    },
    from: (table: string) => createQuery(table, tableResults[table] ?? { data: null, error: null, count: 0 }),
    rpc: vi.fn(async () => ({ data: null, error: null })),
  },
}));

vi.mock('./priceHistoryService', () => ({
  PriceHistoryService: {
    trackPriceChange: vi.fn(async () => undefined),
  },
}));

vi.mock('sonner', () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
  },
}));

describe('non-regression: supplier invoice saving', () => {
  beforeEach(() => {
    insertCalls.length = 0;
    updateCalls.length = 0;
    tableResults.user_subscriptions = {
      data: { invoices_limit: 10, subscription_type: 'premium', invoices_this_month: 0 },
      error: null,
    };
    tableResults.app_43909_invoices = {
      data: {
        id: 'inv-saved-1',
        user_id: USER_ID,
        invoice_number: 'FT-100',
        supplier_id: SUPPLIER_ID,
        supplier_name: 'Ortofruit S.r.l.',
        date: '2026-12-01',
        total_amount: 119,
        is_paid: false,
        notes: '',
        items: [],
        created_at: '2026-12-01T00:00:00.000Z',
        updated_at: '2026-12-01T00:00:00.000Z',
      },
      error: null,
      count: 0,
    };
  });

  it('saves a supplier invoice to app_43909_invoices with the canonical supplier_id', async () => {
    const { addInvoice } = await import('./storage');

    const saved = await addInvoice({
      supplier_id: SUPPLIER_ID,
      supplier_name: 'Ortofruit S.r.l.',
      invoice_number: 'FT-100',
      date: '2026-12-01',
      amount: 119,
      items: [{ product_id: PRODUCT_ID, quantity: 10, price: 2.8, custom_product_name: 'Pomodori' }],
      paid: false,
      created_at: '2026-12-01T00:00:00.000Z',
      updated_at: '2026-12-01T00:00:00.000Z',
    });

    expect(saved).not.toBeNull();
    expect(saved?.supplier_id).toBe(SUPPLIER_ID);

    const invoiceInsert = insertCalls.find((call) => call.table === 'app_43909_invoices');
    expect(invoiceInsert).toBeTruthy();
    const row = Array.isArray(invoiceInsert?.payload) ? invoiceInsert?.payload[0] : invoiceInsert?.payload;
    expect(row).toMatchObject({
      user_id: USER_ID,
      invoice_number: 'FT-100',
      supplier_id: SUPPLIER_ID,
      supplier_name: 'Ortofruit S.r.l.',
      total_amount: 119,
      is_paid: false,
    });
  });
});

describe('non-regression: product price updates and main-page alerts', () => {
  beforeEach(() => {
    insertCalls.length = 0;
    updateCalls.length = 0;
    tableResults.products = {
      data: {
        id: PRODUCT_ID,
        name: 'Pomodori San Marzano',
        price: 3.1,
        previous_price: 2.8,
        category: 'Verdura',
        supplier_id: SUPPLIER_ID,
        vat_rate: 4,
        unit: 'kg',
        code_description: 'POM-1',
        created_at: '2026-11-01T00:00:00.000Z',
        updated_at: '2026-12-01T00:00:00.000Z',
      },
      error: null,
    };
    tableResults.suppliers = {
      data: { name: 'Ortofruit S.r.l.' },
      error: null,
    };
  });

  it('persists price and previous_price when an invoice updates a catalog product', async () => {
    const { updateProduct } = await import('./storage');

    const updated = await updateProduct(PRODUCT_ID, {
      price: 3.1,
      previous_price: 2.8,
      updated_at: '2026-12-01T00:00:00.000Z',
    });

    expect(updated?.price).toBe(3.1);
    expect(updated?.previous_price).toBe(2.8);

    const productUpdate = updateCalls.find((call) => call.table === 'products');
    expect(productUpdate?.payload).toMatchObject({
      price: 3.1,
      previous_price: 2.8,
    });
  });

  it('flags a main-page price-change alert from product price history after an invoice update', () => {
    const products: Product[] = [
      {
        id: PRODUCT_ID,
        name: 'Pomodori San Marzano',
        category: 'Verdura',
        supplier_id: SUPPLIER_ID,
        price: 3.1,
        previous_price: 2.8,
        priceHistory: [
          { price: 2.8, date: '2026-11-01T00:00:00.000Z', reason: 'Original price' },
          { price: 3.1, date: '2026-12-01T00:00:00.000Z', reason: 'Updated from invoice' },
        ],
        created_at: '2026-11-01T00:00:00.000Z',
        updated_at: '2026-12-01T00:00:00.000Z',
      },
    ];

    const alerts = calculatePriceAlertsFromProducts(products, [{ id: SUPPLIER_ID, name: 'Ortofruit S.r.l.' }]);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      productName: 'Pomodori San Marzano',
      supplierName: 'Ortofruit S.r.l.',
      oldPrice: 2.8,
      newPrice: 3.1,
      source: 'product_history',
    });
    expect(alerts[0].changePercent).toBeGreaterThan(0);
  });
});
