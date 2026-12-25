const STORAGE_KEY = 'restos.ownBusinessIdentity';

export interface OwnBusinessIdentity {
  storeName: string;
  vatNumber: string;
  phone: string;
}

const EMPTY_IDENTITY: OwnBusinessIdentity = {
  storeName: '',
  vatNumber: '',
  phone: '',
};

export function loadOwnBusinessExtras(): Pick<OwnBusinessIdentity, 'vatNumber' | 'phone'> {
  if (typeof localStorage === 'undefined') {
    return { vatNumber: '', phone: '' };
  }

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { vatNumber: '', phone: '' };
    const parsed = JSON.parse(raw) as Partial<OwnBusinessIdentity>;
    return {
      vatNumber: typeof parsed.vatNumber === 'string' ? parsed.vatNumber : '',
      phone: typeof parsed.phone === 'string' ? parsed.phone : '',
    };
  } catch {
    return { vatNumber: '', phone: '' };
  }
}

export function saveOwnBusinessExtras(extras: Pick<OwnBusinessIdentity, 'vatNumber' | 'phone'>): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      vatNumber: extras.vatNumber.trim(),
      phone: extras.phone.trim(),
    })
  );
}

export function buildOwnBusinessIdentity(storeName?: string | null): OwnBusinessIdentity {
  const extras = loadOwnBusinessExtras();
  return {
    storeName: (storeName || '').trim(),
    vatNumber: extras.vatNumber,
    phone: extras.phone,
  };
}

export function emptyOwnBusinessIdentity(): OwnBusinessIdentity {
  return { ...EMPTY_IDENTITY };
}
