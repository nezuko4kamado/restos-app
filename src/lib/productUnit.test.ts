import { describe, expect, it } from 'vitest';
import { DEFAULT_PRODUCT_UNIT, normalizeProductUnit } from './productUnit';

describe('normalizeProductUnit', () => {
  it('defaults missing units to pz', () => {
    expect(DEFAULT_PRODUCT_UNIT).toBe('pz');
    expect(normalizeProductUnit(undefined)).toBe('pz');
    expect(normalizeProductUnit('')).toBe('pz');
    expect(normalizeProductUnit('   ')).toBe('pz');
  });

  it('normalizes piece variants to pz', () => {
    for (const unit of ['pz', 'PZ', 'ud', 'un', 'uds', 'unit', 'pcs', 'U']) {
      expect(normalizeProductUnit(unit)).toBe('pz');
    }
  });

  it('keeps explicit weight and volume units', () => {
    expect(normalizeProductUnit('kg')).toBe('kg');
    expect(normalizeProductUnit('KG')).toBe('kg');
    expect(normalizeProductUnit('g')).toBe('g');
    expect(normalizeProductUnit('gr')).toBe('g');
    expect(normalizeProductUnit('l')).toBe('l');
    expect(normalizeProductUnit('lt')).toBe('l');
    expect(normalizeProductUnit('ml')).toBe('ml');
    expect(normalizeProductUnit('cl')).toBe('cl');
  });
});
