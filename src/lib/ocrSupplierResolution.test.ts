import { describe, expect, it } from 'vitest';
import {
  businessNamesMatch,
  isPlaceholderStoreName,
  matchesOwnBusiness,
  resolveOcrSupplier,
  wouldCreateOwnBusinessSupplier,
} from './ocrSupplierResolution';
import type { OwnBusinessIdentity } from './ownBusinessIdentity';

const identity: OwnBusinessIdentity = {
  storeName: 'Amalfi Ristorante Italiano',
  vatNumber: '',
  phone: '',
};

const suppliers = [
  { id: 'euroalse', name: 'EUROALSE S.L.', phone: '961668882', email: 'euroalse@gmail.com' },
  { id: 'orto', name: 'Ortofruit S.r.l.', phone: '111222333', email: 'orto@example.com' },
];

describe('own-company matching', () => {
  it('matches legal suffixes such as S.L. and S.r.l.', () => {
    expect(businessNamesMatch('Amalfi Ristorante Italiano', 'AMALFI RISTORANTE ITALIANO, SL')).toBe(true);
    expect(businessNamesMatch('Ortofruit', 'Ortofruit S.r.l.')).toBe(true);
    expect(matchesOwnBusiness({ name: 'AMALFI RISTORANTE ITALIANO, SL' }, identity)).toBe(true);
  });

  it('ignores the default placeholder store name', () => {
    expect(isPlaceholderStoreName('Il Mio Ristorante')).toBe(true);
    expect(isPlaceholderStoreName('My Restaurant')).toBe(true);
    expect(
      matchesOwnBusiness(
        { name: 'Il Mio Ristorante' },
        { storeName: 'Il Mio Ristorante', vatNumber: '', phone: '' }
      )
    ).toBe(false);
  });

  it('never treats a placeholder identity as the extracted supplier', () => {
    const resolution = resolveOcrSupplier(
      { name: 'EUROALSE S.L.' },
      suppliers,
      { storeName: 'Il Mio Ristorante', vatNumber: '', phone: '' }
    );
    expect(resolution.flaggedAsOwnBusiness).toBe(false);
    expect(resolution.matchedSupplier?.id).toBe('euroalse');
  });
});

describe('fallback matching against existing suppliers', () => {
  it('matches by normalized name, phone digits, or email', () => {
    expect(resolveOcrSupplier({ name: 'euroalse sl' }, suppliers, identity).matchedSupplier?.id).toBe('euroalse');
    expect(resolveOcrSupplier({ name: 'Unknown Vendor', phone: '961 668 882' }, suppliers, identity).matchedSupplier?.id).toBe('euroalse');
    expect(resolveOcrSupplier({ name: 'Unknown Vendor', email: 'Euroalse@gmail.com' }, suppliers, identity).matchedSupplier?.id).toBe('euroalse');
  });

  it('uses OCR candidates and raw text when the extracted name is the user business', () => {
    const byCandidate = resolveOcrSupplier(
      {
        name: 'AMALFI RISTORANTE ITALIANO, SL',
        candidates: ['AMALFI RISTORANTE ITALIANO, SL', 'EUROALSE S.L.'],
      },
      suppliers,
      identity
    );
    expect(byCandidate.flaggedAsOwnBusiness).toBe(true);
    expect(byCandidate.matchedSupplier?.id).toBe('euroalse');
    expect(byCandidate.needsConfirmation).toBe(true);

    const byRawText = resolveOcrSupplier(
      {
        name: 'AMALFI RISTORANTE ITALIANO, SL',
        rawTextHint: 'Factura EUROALSE S.L. cliente AMALFI RISTORANTE ITALIANO SL',
      },
      suppliers,
      identity
    );
    expect(byRawText.matchedSupplier?.id).toBe('euroalse');
  });
});

describe('new-supplier confirmation and own-company warning', () => {
  it('requires confirmation for a brand-new supplier', () => {
    const resolution = resolveOcrSupplier({ name: 'Nuevo Proveedor SL' }, suppliers, identity);
    expect(resolution.isNewSupplier).toBe(true);
    expect(resolution.needsConfirmation).toBe(true);
    expect(resolution.flaggedAsOwnBusiness).toBe(false);
  });

  it('flags the own business and blocks saving it as a supplier', () => {
    const resolution = resolveOcrSupplier(
      { name: 'AMALFI RISTORANTE ITALIANO, SL' },
      suppliers,
      identity
    );
    expect(resolution.flaggedAsOwnBusiness).toBe(true);
    expect(resolution.needsConfirmation).toBe(true);
    expect(wouldCreateOwnBusinessSupplier('Amalfi Ristorante Italiano SL', identity)).toBe(true);
  });

  it('does not require confirmation when a known supplier is matched cleanly', () => {
    const resolution = resolveOcrSupplier({ name: 'EUROALSE S.L.', phone: '961668882' }, suppliers, identity);
    expect(resolution.matchedSupplier?.id).toBe('euroalse');
    expect(resolution.needsConfirmation).toBe(false);
  });
});
