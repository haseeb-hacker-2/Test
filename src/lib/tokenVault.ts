// Local device-only encrypted token vault using Web Crypto (AES-GCM-256)
// with a non-extractable CryptoKey stored in IndexedDB.
// Tokens never leave the user's device storage and are never synced to Firestore or backend logs.

const DB_NAME = 'haseeb_token_vault_v1';
const STORE_NAME = 'keys';
const KEY_ID = 'gh_pat_key';
const STORAGE_KEY = 'haseeb_gh_token_enc_v1';

interface StoredPayload {
  iv: string;
  ct: string;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function openKeyDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB unavailable'));
  });
}

async function getOrCreateVaultKey(createIfMissing: boolean): Promise<CryptoKey | null> {
  if (typeof window === 'undefined' || !window.crypto?.subtle || !window.indexedDB) {
    return null;
  }
  const db = await openKeyDb();
  try {
    const existing = await new Promise<CryptoKey | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(KEY_ID);
      req.onsuccess = () => resolve(req.result as CryptoKey | undefined);
      req.onerror = () => reject(req.error);
    });
    if (existing) return existing;
    if (!createIfMissing) return null;

    const generated = await window.crypto.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      false, // non-extractable key
      ['encrypt', 'decrypt'],
    );
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(generated, KEY_ID);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return generated;
  } finally {
    db.close();
  }
}

export async function saveEncryptedToken(token: string): Promise<void> {
  const clean = token.trim();
  if (!clean) {
    await clearEncryptedToken();
    return;
  }
  try {
    const key = await getOrCreateVaultKey(true);
    if (!key) return;
    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(clean);
    const cipherBuf = await window.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
    const payload: StoredPayload = {
      iv: bytesToBase64(iv),
      ct: bytesToBase64(new Uint8Array(cipherBuf)),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Non-fatal: keep token in React memory for the current session
  }
}

export async function loadEncryptedToken(): Promise<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return '';
    const parsed = JSON.parse(raw) as Partial<StoredPayload>;
    if (typeof parsed.iv !== 'string' || typeof parsed.ct !== 'string') {
      return '';
    }
    const key = await getOrCreateVaultKey(false);
    if (!key) return '';
    const iv = base64ToBytes(parsed.iv);
    const ct = base64ToBytes(parsed.ct);
    const plainBuf = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ct as BufferSource,
    );
    return new TextDecoder().decode(plainBuf).trim();
  } catch {
    return '';
  }
}

export async function clearEncryptedToken(): Promise<void> {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage error
  }
  try {
    if (typeof window !== 'undefined' && window.indexedDB) {
      const db = await openKeyDb();
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(KEY_ID);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
      db.close();
    }
  } catch {
    // Ignore cleanup error
  }
}
