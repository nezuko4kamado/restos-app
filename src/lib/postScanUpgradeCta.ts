export type SubscriptionPlan = 'free' | 'basic' | 'pro' | 'premium' | string;

export interface PostScanUpgradeCtaInput {
  plan?: SubscriptionPlan | null;
  increasedCount: number;
  remainingScans?: number | null;
}

export function normalizePlan(plan?: SubscriptionPlan | null): string {
  return String(plan || 'free').trim().toLowerCase();
}

export function isPaidUnlimitedUpgradePlan(plan?: SubscriptionPlan | null): boolean {
  const normalized = normalizePlan(plan);
  return normalized === 'pro' || normalized === 'premium' || normalized === 'paid';
}

export function getRemainingScans(scansUsed?: number | null, scansLimit?: number | null): number | null {
  if (typeof scansLimit !== 'number' || !Number.isFinite(scansLimit) || scansLimit < 0) {
    return null;
  }
  const used = typeof scansUsed === 'number' && Number.isFinite(scansUsed) ? scansUsed : 0;
  return Math.max(0, scansLimit - used);
}

/**
 * Contextual upgrade CTA is only for Free/Basic users, and only at a high-relevance
 * moment: a detected hike, or when remaining scans are low. Never blocks invoice review.
 */
export function shouldShowPostScanUpgradeCta(input: PostScanUpgradeCtaInput): boolean {
  if (isPaidUnlimitedUpgradePlan(input.plan)) {
    return false;
  }

  if (input.increasedCount > 0) {
    return true;
  }

  return typeof input.remainingScans === 'number' && input.remainingScans <= 2;
}
