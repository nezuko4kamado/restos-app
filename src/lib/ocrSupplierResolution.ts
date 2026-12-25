import { findSimilarSupplier, normalizeSupplierName } from '@/lib/supplierUtils';
import type { OwnBusinessIdentity } from '@/lib/ownBusinessIdentity';

export const normalizeBusinessName = normalizeSupplierName;

export const PLACEHOLDER_STORE_NAMES = [
  'Il Mio Ristorante',
  'Il Mio Negozio',
  'My Restaurant',
  'My Store',
  'My Business',
  'Ristorante Demo',
];

export interface SupplierLike {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  mobile?: string;
}

export interface OcrSupplierHints {
  name?: string;
  phone?: string;
  mobile?: string;
  email?: string;
  vat_number?: string;
  candidates?: string[];
  rawTextHint?: string;
}

export interface OcrSupplierResolution<T extends SupplierLike> {
  extractedName: string;
  flaggedAsOwnBusiness: boolean;
  matchedSupplier: T | null;
  suggestedSupplier: T | null;
  isNewSupplier: boolean;
  needsConfirmation: boolean;
  candidateNames: string[];
}

const PLACEHOLDER_KEYS = new Set(
  PLACEHOLDER_STORE_NAMES.map((name) => normalizeBusinessName(name)).filter(Boolean)
);

export function stripAccents(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function isPlaceholderStoreName(storeName?: string | null): boolean {
  const key = normalizeBusinessName(storeName || '');
  return !key || PLACEHOLDER_KEYS.has(key);
}

export function digitsOnly(value?: string | null): string {
  return (value || '').replace(/\D/g, '');
}

export function phonesMatch(left?: string | null, right?: string | null): boolean {
  const a = digitsOnly(left);
  const b = digitsOnly(right);
  if (a.length < 7 || b.length < 7) return false;
  return a === b || a.endsWith(b) || b.endsWith(a);
}

export function vatNumbersMatch(left?: string | null, right?: string | null): boolean {
  const a = (left || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
  const b = (right || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
  return a.length >= 6 && a === b;
}

export function businessNamesMatch(left?: string | null, right?: string | null): boolean {
  const a = normalizeBusinessName(left || '');
  const b = normalizeBusinessName(right || '');
  if (!a || !b) return false;
  if (a === b) return true;

  const shorter = a.length <= b.length ? a : b;
  const longer = a.length <= b.length ? b : a;
  const shorterTokens = shorter.split(' ');

  if (shorter.length >= 12 || shorterTokens.length >= 2) {
    return longer === shorter || longer.startsWith(`${shorter} `);
  }

  return false;
}

export function matchesOwnBusiness(
  candidate: { name?: string | null; phone?: string | null; vat_number?: string | null },
  identity: OwnBusinessIdentity
): boolean {
  if (!isPlaceholderStoreName(identity.storeName) && businessNamesMatch(candidate.name, identity.storeName)) {
    return true;
  }

  if (identity.vatNumber && vatNumbersMatch(candidate.vat_number, identity.vatNumber)) {
    return true;
  }

  if (identity.phone && phonesMatch(candidate.phone, identity.phone)) {
    return true;
  }

  return false;
}

function uniqueNames(values: Array<string | undefined | null>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const trimmed = (value || '').replace(/\s+/g, ' ').trim();
    if (!trimmed) continue;
    const key = normalizeBusinessName(trimmed) || trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

export function collectCandidateNames(hints: OcrSupplierHints): string[] {
  return uniqueNames([hints.name, ...(hints.candidates || [])]);
}

export function findSupplierInRawText<T extends SupplierLike>(
  rawText: string | undefined,
  suppliers: T[],
  identity: OwnBusinessIdentity
): T | null {
  const haystack = normalizeBusinessName(rawText || '');
  if (!haystack) return null;

  let best: T | null = null;
  let bestLength = 0;

  for (const supplier of suppliers) {
    if (matchesOwnBusiness({ name: supplier.name, phone: supplier.phone }, identity)) continue;
    const needle = normalizeBusinessName(supplier.name);
    if (needle.length < 4) continue;
    if (haystack.includes(needle) && needle.length > bestLength) {
      best = supplier;
      bestLength = needle.length;
    }
  }

  return best;
}

export function matchExistingSupplier<T extends SupplierLike>(
  hints: OcrSupplierHints,
  suppliers: T[],
  identity: OwnBusinessIdentity,
  options?: { ignoreExtractedContact?: boolean }
): T | null {
  const usableSuppliers = suppliers.filter(
    (supplier) => !matchesOwnBusiness({ name: supplier.name, phone: supplier.phone }, identity)
  );

  const candidateNames = collectCandidateNames(hints).filter(
    (name) => !matchesOwnBusiness({ name }, identity)
  );

  if (!options?.ignoreExtractedContact) {
    const byContact = findSimilarSupplier(
      hints.name || candidateNames[0] || '',
      usableSuppliers,
      80,
      hints.email,
      hints.phone || hints.mobile
    );
    if (byContact) return byContact;
  }

  for (const candidateName of candidateNames) {
    const exact = usableSuppliers.find((supplier) => businessNamesMatch(supplier.name, candidateName));
    if (exact) return exact;

    const similar = findSimilarSupplier(candidateName, usableSuppliers, 86);
    if (similar) return similar;
  }

  return findSupplierInRawText(hints.rawTextHint, usableSuppliers, identity);
}

export function resolveOcrSupplier<T extends SupplierLike>(
  hints: OcrSupplierHints,
  suppliers: T[],
  identity: OwnBusinessIdentity
): OcrSupplierResolution<T> {
  const extractedName = (hints.name || '').trim();
  const flaggedAsOwnBusiness = matchesOwnBusiness(
    { name: extractedName, phone: hints.phone || hints.mobile, vat_number: hints.vat_number },
    identity
  );

  const matchedSupplier = matchExistingSupplier(hints, suppliers, identity, {
    ignoreExtractedContact: flaggedAsOwnBusiness,
  });

  const suggestedSupplier = matchedSupplier;
  const isNewSupplier = !matchedSupplier;
  const needsConfirmation = flaggedAsOwnBusiness || isNewSupplier;

  return {
    extractedName,
    flaggedAsOwnBusiness,
    matchedSupplier,
    suggestedSupplier,
    isNewSupplier,
    needsConfirmation,
    candidateNames: collectCandidateNames(hints),
  };
}

export function wouldCreateOwnBusinessSupplier(
  supplierName: string,
  identity: OwnBusinessIdentity
): boolean {
  return matchesOwnBusiness({ name: supplierName }, identity);
}

export function namesMatchForConfirm(left: string, right: string): boolean {
  return (
    businessNamesMatch(left, right) ||
    normalizeSupplierName(left) === normalizeSupplierName(right)
  );
}
