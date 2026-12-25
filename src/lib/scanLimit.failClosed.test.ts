import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./supabase', () => ({
  isSupabaseConfigured: () => true,
  getCurrentUser: async () => ({ id: 'user-111' }),
  supabase: {
    from: () => ({
      select: () => ({
        eq: () => ({
          single: async () => ({ data: null, error: { message: 'unavailable' } }),
          maybeSingle: async () => ({ data: null, error: { message: 'unavailable' } }),
        }),
      }),
      insert: async () => ({ error: null }),
      update: () => ({ eq: async () => ({ error: null }) }),
    }),
    rpc: async () => ({ error: null }),
    auth: {
      getUser: async () => ({ data: { user: { id: 'user-111' } }, error: null }),
    },
  },
}));

vi.mock('sonner', () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

describe('checkScanLimit fail-closed', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('denies scanning when subscription limits cannot be read', async () => {
    const { checkScanLimit } = await import('./storage');
    await expect(checkScanLimit()).resolves.toBe(false);
  });
});
