const UNIT_ALIASES: Record<string, string> = {
  pz: 'pz',
  pzs: 'pz',
  pezzo: 'pz',
  pezzi: 'pz',
  piece: 'pz',
  pieces: 'pz',
  pc: 'pz',
  pcs: 'pz',
  ud: 'pz',
  uds: 'pz',
  u: 'pz',
  un: 'pz',
  unidad: 'pz',
  unidades: 'pz',
  unid: 'pz',
  unit: 'pz',
  units: 'pz',
  unita: 'pz',
  unità: 'pz',
  nr: 'pz',
  kg: 'kg',
  kilo: 'kg',
  kilos: 'kg',
  kilogram: 'kg',
  kilograms: 'kg',
  kilogrammo: 'kg',
  kilogrammi: 'kg',
  g: 'g',
  gr: 'g',
  grs: 'g',
  gram: 'g',
  grams: 'g',
  grammo: 'g',
  grammi: 'g',
  l: 'l',
  lt: 'l',
  litro: 'l',
  litros: 'l',
  litri: 'l',
  liter: 'l',
  liters: 'l',
  litre: 'l',
  litres: 'l',
  ml: 'ml',
  millilitro: 'ml',
  millilitri: 'ml',
  milliliter: 'ml',
  milliliters: 'ml',
  cl: 'cl',
  centilitro: 'cl',
  centilitri: 'cl',
  centiliter: 'cl',
  centiliters: 'cl',
};

export const DEFAULT_PRODUCT_UNIT = 'pz';

export function normalizeProductUnit(unit?: string | null): string {
  const raw = String(unit ?? '')
    .trim()
    .toLowerCase()
    .replace(/\.+$/, '');

  if (!raw) return DEFAULT_PRODUCT_UNIT;
  return UNIT_ALIASES[raw] || raw;
}
