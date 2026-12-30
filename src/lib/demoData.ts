import type { Product, Supplier, Order, Invoice, Settings } from '@/types';
import type { ProductComparison } from '@/lib/storage';

/**
 * Realistic demo data for the RESTOS restaurant management app.
 * Used when users enter "Demo Mode" without registering.
 */

const now = new Date().toISOString();
const oneWeekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
const twoWeeksAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();
const oneMonthAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

export const DEMO_USER_ID = 'demo-user-000';

export const demoSuppliers: Supplier[] = [
  {
    id: 'demo-sup-001',
    name: 'Ortofruit S.r.l.',
    contact: 'Marco Bianchi',
    email: 'info@ortofruit.it',
    phone: '+39 02 1234567',
    address: 'Via Roma 42, Milano',
    notes: 'Consegna lunedì e giovedì',
    is_whitelisted: true,
    created_at: oneMonthAgo,
    updated_at: now,
    user_id: DEMO_USER_ID,
  },
  {
    id: 'demo-sup-002',
    name: 'Macelleria Rossi',
    contact: 'Giuseppe Rossi',
    email: 'ordini@macelleriarossi.it',
    phone: '+39 06 7654321',
    address: 'Via Garibaldi 15, Roma',
    notes: 'Carne premium, ordine minimo €200',
    created_at: oneMonthAgo,
    updated_at: now,
    user_id: DEMO_USER_ID,
  },
  {
    id: 'demo-sup-003',
    name: 'Bevande Express',
    contact: 'Anna Verdi',
    email: 'ordini@bevandeexpress.it',
    phone: '+39 055 9876543',
    address: 'Via Dante 8, Firenze',
    notes: 'Consegna in 24h',
    created_at: oneMonthAgo,
    updated_at: now,
    user_id: DEMO_USER_ID,
  },
];

export const demoProducts: Product[] = [
  {
    id: 'demo-prod-013',
    name: 'ROLLO BASURA',
    category: 'Dispensa',
    supplier_id: 'demo-sup-001',
    price: 1.66,
    previous_price: 0.47,
    unit_price: 2.77,
    discounted_price: 1.66,
    discount_percent: 40,
    discount_amount: 1.11,
    unit: 'pz',
    vat_rate: 21,
    code_description: 'ROLLO-BASURA',
    created_at: oneMonthAgo,
    updated_at: now,
    user_id: DEMO_USER_ID,
  },
  {
    id: 'demo-prod-014',
    name: 'GUANTE NITRILO NEGRO t-m PROF 5.5 GR PQ 100 U.',
    category: 'Dispensa',
    supplier_id: 'demo-sup-001',
    price: 2.06,
    previous_price: 5.15,
    unit_price: 5.15,
    discounted_price: 2.06,
    discount_percent: 60,
    discount_amount: 3.09,
    unit: 'pz',
    vat_rate: 21,
    code_description: 'GT011P',
    created_at: oneMonthAgo,
    updated_at: now,
    user_id: DEMO_USER_ID,
  },
  {
    id: 'demo-prod-012',
    name: 'Cassa Pomodori Pelati',
    category: 'Verdure',
    supplier_id: 'demo-sup-001',
    price: 18.00,
    previous_price: 9.00,
    unit: 'pz',
    vat_rate: 4,
    code_description: 'POM-CASE',
    price_history: [
      { price: 9.00, date: oneMonthAgo },
      { price: 18.00, date: now },
    ],
    created_at: oneMonthAgo,
    updated_at: now,
    user_id: DEMO_USER_ID,
  },
  {
    id: 'demo-prod-001',
    name: 'Pomodori San Marzano',
    category: 'Verdure',
    supplier_id: 'demo-sup-001',
    price: 2.80,
    previous_price: 3.20,
    unit: 'kg',
    vat_rate: 4,
    price_history: [
      { price: 3.10, date: oneMonthAgo },
      { price: 2.90, date: twoWeeksAgo },
      { price: 2.80, date: now },
    ],
    created_at: oneMonthAgo,
    updated_at: now,
    user_id: DEMO_USER_ID,
  },
  {
    id: 'demo-prod-002',
    name: 'Mozzarella di Bufala DOP',
    category: 'Latticini',
    supplier_id: 'demo-sup-001',
    price: 12.50,
    previous_price: 10.80,
    unit: 'kg',
    vat_rate: 4,
    price_history: [
      { price: 11.80, date: oneMonthAgo },
      { price: 12.50, date: now },
    ],
    created_at: oneMonthAgo,
    updated_at: now,
    user_id: DEMO_USER_ID,
  },
  {
    id: 'demo-prod-003',
    name: 'Filetto di Manzo',
    category: 'Carne',
    supplier_id: 'demo-sup-002',
    price: 38.00,
    previous_price: 32.00,
    unit: 'kg',
    vat_rate: 10,
    price_history: [
      { price: 36.50, date: oneMonthAgo },
      { price: 38.00, date: now },
    ],
    created_at: oneMonthAgo,
    updated_at: now,
    user_id: DEMO_USER_ID,
  },
  {
    id: 'demo-prod-004',
    name: 'Petto di Pollo',
    category: 'Carne',
    supplier_id: 'demo-sup-002',
    price: 8.90,
    previous_price: 10.20,
    unit: 'kg',
    vat_rate: 10,
    price_history: [
      { price: 9.20, date: oneMonthAgo },
      { price: 8.90, date: now },
    ],
    created_at: oneMonthAgo,
    updated_at: now,
    user_id: DEMO_USER_ID,
  },
  {
    id: 'demo-prod-005',
    name: 'Olio Extra Vergine di Oliva',
    category: 'Condimenti',
    supplier_id: 'demo-sup-001',
    price: 9.50,
    previous_price: 8.20,
    unit: 'lt',
    vat_rate: 4,
    price_history: [
      { price: 8.90, date: oneMonthAgo },
      { price: 9.50, date: now },
    ],
    created_at: oneMonthAgo,
    updated_at: now,
    user_id: DEMO_USER_ID,
  },
  {
    id: 'demo-prod-006',
    name: 'Vino Chianti Classico',
    category: 'Bevande',
    supplier_id: 'demo-sup-003',
    price: 7.80,
    unit: 'bt',
    vat_rate: 22,
    price_history: [
      { price: 7.50, date: oneMonthAgo },
      { price: 7.80, date: now },
    ],
    created_at: oneMonthAgo,
    updated_at: now,
    user_id: DEMO_USER_ID,
  },
  {
    id: 'demo-prod-007',
    name: 'Acqua Minerale Naturale',
    category: 'Bevande',
    supplier_id: 'demo-sup-003',
    price: 0.35,
    unit: 'bt',
    vat_rate: 22,
    price_history: [
      { price: 0.32, date: oneMonthAgo },
      { price: 0.35, date: now },
    ],
    created_at: oneMonthAgo,
    updated_at: now,
    user_id: DEMO_USER_ID,
  },
  {
    id: 'demo-prod-008',
    name: 'Farina 00',
    category: 'Dispensa',
    supplier_id: 'demo-sup-001',
    price: 1.20,
    unit: 'kg',
    vat_rate: 4,
    price_history: [
      { price: 1.10, date: oneMonthAgo },
      { price: 1.20, date: now },
    ],
    created_at: oneMonthAgo,
    updated_at: now,
    user_id: DEMO_USER_ID,
  },
  {
    id: 'demo-prod-009',
    name: 'Pomodori San Marzano',
    category: 'Verdure',
    supplier_id: 'demo-sup-002',
    price: 3.40,
    unit: 'kg',
    vat_rate: 4,
    price_history: [
      { price: 3.40, date: now },
    ],
    created_at: oneMonthAgo,
    updated_at: now,
    user_id: DEMO_USER_ID,
  },
  {
    id: 'demo-prod-010',
    name: 'Olio Extra Vergine di Oliva',
    category: 'Condimenti',
    supplier_id: 'demo-sup-003',
    price: 11.20,
    unit: 'lt',
    vat_rate: 4,
    price_history: [
      { price: 11.20, date: now },
    ],
    created_at: oneMonthAgo,
    updated_at: now,
    user_id: DEMO_USER_ID,
  },
  {
    id: 'demo-prod-011',
    name: 'Mozzarella di Bufala DOP',
    category: 'Latticini',
    supplier_id: 'demo-sup-003',
    price: 14.10,
    unit: 'kg',
    vat_rate: 4,
    price_history: [
      { price: 14.10, date: now },
    ],
    created_at: oneMonthAgo,
    updated_at: now,
    user_id: DEMO_USER_ID,
  },
  {
    id: 'demo-prod-015',
    name: 'CERVEZA MORETTI LAGER 33cl x 24',
    category: 'Bevande',
    supplier_id: 'demo-sup-001',
    price: 0.70,
    unit: 'pz',
    vat_rate: 22,
    created_at: oneMonthAgo,
    updated_at: now,
    user_id: DEMO_USER_ID,
  },
  {
    id: 'demo-prod-016',
    name: 'BIRRA MORETTI BAFFONE 33 CL*24 (UN)',
    category: 'Bevande',
    supplier_id: 'demo-sup-003',
    price: 0.83,
    unit: 'pz',
    vat_rate: 22,
    created_at: oneMonthAgo,
    updated_at: now,
    user_id: DEMO_USER_ID,
  },
];

export const DEMO_COMPARISONS_KEY = 'restos_demo_comparisons';

export function readDemoComparisons(): ProductComparison[] {
  try {
    const stored = localStorage.getItem(DEMO_COMPARISONS_KEY);
    if (stored) {
      return JSON.parse(stored) as ProductComparison[];
    }
  } catch (error) {
    console.error('Error reading demo comparisons:', error);
  }
  localStorage.setItem(DEMO_COMPARISONS_KEY, JSON.stringify(demoProductComparisons));
  return demoProductComparisons;
}

export function writeDemoComparisons(comparisons: ProductComparison[]) {
  localStorage.setItem(DEMO_COMPARISONS_KEY, JSON.stringify(comparisons));
}

export const demoProductComparisons: ProductComparison[] = [
  {
    id: 'demo-cmp-001',
    user_id: DEMO_USER_ID,
    product_id_1: 'demo-prod-001',
    product_id_2: 'demo-prod-009',
    created_at: oneWeekAgo,
  },
  {
    id: 'demo-cmp-002',
    user_id: DEMO_USER_ID,
    product_id_1: 'demo-prod-005',
    product_id_2: 'demo-prod-010',
    created_at: twoWeeksAgo,
  },
  {
    id: 'demo-cmp-003',
    user_id: DEMO_USER_ID,
    product_id_1: 'demo-prod-002',
    product_id_2: 'demo-prod-011',
    created_at: now,
  },
  {
    id: 'demo-cmp-004',
    user_id: DEMO_USER_ID,
    product_id_1: 'demo-prod-015',
    product_id_2: 'demo-prod-016',
    created_at: now,
  },
];

export const demoOrders: Order[] = [
  {
    id: 'demo-ord-001',
    supplier_id: 'demo-sup-001',
    items: [
      { product_id: 'demo-prod-001', quantity: 10, price: 2.80 },
      { product_id: 'demo-prod-002', quantity: 5, price: 12.50 },
      { product_id: 'demo-prod-005', quantity: 3, price: 9.50 },
    ],
    order_date: oneWeekAgo,
    total_amount: 119.00,
    status: 'delivered',
    created_at: oneWeekAgo,
    updated_at: now,
    user_id: DEMO_USER_ID,
  },
  {
    id: 'demo-ord-002',
    supplier_id: 'demo-sup-002',
    items: [
      { product_id: 'demo-prod-003', quantity: 3, price: 38.00 },
      { product_id: 'demo-prod-004', quantity: 8, price: 8.90 },
    ],
    order_date: now,
    total_amount: 185.20,
    status: 'pending',
    created_at: now,
    updated_at: now,
    user_id: DEMO_USER_ID,
  },
  {
    id: 'demo-ord-003',
    supplier_id: 'demo-sup-003',
    items: [
      { product_id: 'demo-prod-006', quantity: 12, price: 7.80 },
      { product_id: 'demo-prod-007', quantity: 48, price: 0.35 },
    ],
    order_date: twoWeeksAgo,
    total_amount: 110.40,
    status: 'confirmed',
    created_at: twoWeeksAgo,
    updated_at: now,
    user_id: DEMO_USER_ID,
  },
];

export const demoInvoices: Invoice[] = [
  {
    id: 'demo-inv-001',
    supplier_id: 'demo-sup-001',
    supplier_name: 'Ortofruit S.r.l.',
    invoice_number: 'FT-2025-0142',
    date: oneWeekAgo,
    amount: 119.00,
    total_amount: 119.00,
    items: [
      { product_id: 'demo-prod-001', quantity: 10, price: 2.80, custom_product_name: 'Pomodori San Marzano' },
      { product_id: 'demo-prod-002', quantity: 5, price: 12.50, custom_product_name: 'Mozzarella di Bufala DOP' },
      { product_id: 'demo-prod-005', quantity: 3, price: 9.50, custom_product_name: 'Olio Extra Vergine di Oliva' },
    ],
    paid: true,
    is_paid: true,
    isPaid: true,
    created_at: oneWeekAgo,
    updated_at: now,
    user_id: DEMO_USER_ID,
  },
  {
    id: 'demo-inv-002',
    supplier_id: 'demo-sup-002',
    supplier_name: 'Macelleria Rossi',
    invoice_number: 'FT-2025-0087',
    date: twoWeeksAgo,
    amount: 245.50,
    total_amount: 245.50,
    items: [
      { product_id: 'demo-prod-003', quantity: 4, price: 38.00, custom_product_name: 'Filetto di Manzo' },
      { product_id: 'demo-prod-004', quantity: 10, price: 8.90, custom_product_name: 'Petto di Pollo' },
    ],
    paid: true,
    is_paid: true,
    isPaid: true,
    created_at: twoWeeksAgo,
    updated_at: now,
    user_id: DEMO_USER_ID,
  },
  {
    id: 'demo-inv-003',
    supplier_id: 'demo-sup-003',
    supplier_name: 'Bevande Express',
    invoice_number: 'FT-2025-0203',
    date: now,
    amount: 110.40,
    total_amount: 110.40,
    items: [
      { product_id: 'demo-prod-006', quantity: 12, price: 7.80, custom_product_name: 'Vino Chianti Classico' },
      { product_id: 'demo-prod-007', quantity: 48, price: 0.35, custom_product_name: 'Acqua Minerale Naturale' },
    ],
    paid: false,
    is_paid: false,
    isPaid: false,
    created_at: now,
    updated_at: now,
    user_id: DEMO_USER_ID,
  },
];

export const demoSettings: Settings = {
  country: 'IT',
  language: 'it',
  defaultCurrency: 'EUR',
  storeName: 'Ristorante Demo',
  notifications: {
    price_change_threshold: 10,
    recurring_order_reminder_days: 3,
    enable_price_alerts: true,
    enable_recurring_reminders: true,
  },
};

export const demoPriceAlerts = [
  {
    product: demoProducts.find((product) => product.id === 'demo-prod-001')!,
    oldPrice: 3.10,
    newPrice: 2.80,
    changePercent: -9.7,
  },
  {
    product: demoProducts.find((product) => product.id === 'demo-prod-003')!,
    oldPrice: 36.50,
    newPrice: 38.00,
    changePercent: 4.1,
  },
];