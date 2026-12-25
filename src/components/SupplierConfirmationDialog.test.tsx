import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { LanguageProvider } from '@/lib/i18n';
import { SupplierConfirmationDialog } from './SupplierConfirmationDialog';

vi.mock('@/lib/storage', () => ({
  getSettings: async () => ({ storeName: 'Amalfi Ristorante Italiano' }),
}));

const suppliers = [
  {
    id: 'euroalse',
    name: 'EUROALSE S.L.',
    phone: '961668882',
    email: 'euroalse@gmail.com',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  },
];

beforeEach(() => {
  localStorage.setItem('language', 'it');
});

function renderDialog(detectedSupplierName: string, candidates?: string[]) {
  return render(
    <LanguageProvider>
      <SupplierConfirmationDialog
        isOpen
        detectedSupplierName={detectedSupplierName}
        existingSuppliers={suppliers}
        storeName="Amalfi Ristorante Italiano"
        ocrHints={{ name: detectedSupplierName, candidates }}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />
    </LanguageProvider>
  );
}

describe('SupplierConfirmationDialog', () => {
  it('warns when OCR extracted the user own business and offers the real supplier', async () => {
    renderDialog('AMALFI RISTORANTE ITALIANO, SL', ['AMALFI RISTORANTE ITALIANO, SL', 'EUROALSE S.L.']);
    expect(await screen.findByText(/Questo nome corrisponde alla tua attività/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Usa EUROALSE S.L./i })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Crea nuovo fornitore/i })).toBeNull();
  });

  it('highlights a brand-new supplier and keeps a one-tap existing picker', async () => {
    renderDialog('Nuevo Proveedor SL');
    expect(await screen.findByText(/Questo è un nuovo fornitore/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Crea nuovo fornitore/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /EUROALSE S.L./i })).toBeTruthy();
  });
});
