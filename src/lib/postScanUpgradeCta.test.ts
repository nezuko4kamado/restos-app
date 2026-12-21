import { describe, expect, it } from 'vitest';
import { getRemainingScans, shouldShowPostScanUpgradeCta } from './postScanUpgradeCta';

describe('post-scan upgrade CTA visibility', () => {
  it('shows the CTA to Free and Basic users when price hikes are found', () => {
    expect(shouldShowPostScanUpgradeCta({ plan: 'free', increasedCount: 2, remainingScans: 8 })).toBe(true);
    expect(shouldShowPostScanUpgradeCta({ plan: 'basic', increasedCount: 1, remainingScans: 12 })).toBe(true);
  });

  it('shows the CTA to Free and Basic users when remaining scans are low', () => {
    expect(shouldShowPostScanUpgradeCta({ plan: 'free', increasedCount: 0, remainingScans: 2 })).toBe(true);
    expect(shouldShowPostScanUpgradeCta({ plan: 'basic', increasedCount: 0, remainingScans: 1 })).toBe(true);
  });

  it('never shows the CTA to Pro or Premium users', () => {
    expect(shouldShowPostScanUpgradeCta({ plan: 'pro', increasedCount: 3, remainingScans: 1 })).toBe(false);
    expect(shouldShowPostScanUpgradeCta({ plan: 'premium', increasedCount: 4, remainingScans: 0 })).toBe(false);
    expect(shouldShowPostScanUpgradeCta({ plan: 'paid', increasedCount: 1, remainingScans: 2 })).toBe(false);
  });

  it('hides the CTA for Free users when there are no hikes and scans are not low', () => {
    expect(shouldShowPostScanUpgradeCta({ plan: 'free', increasedCount: 0, remainingScans: 7 })).toBe(false);
  });

  it('computes remaining scans and treats unlimited plans as not low', () => {
    expect(getRemainingScans(8, 10)).toBe(2);
    expect(getRemainingScans(3, -1)).toBeNull();
  });
});
