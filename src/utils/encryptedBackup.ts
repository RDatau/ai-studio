import { getHistory, addHistoryItem, clearHistory } from './db';

const MAGIC_BYTES = new TextEncoder().encode('AISTDB01'); // 8 bytes
const FORMAT_VERSION_V1 = 1;
const FORMAT_VERSION_V2 = 2;
const DEFAULT_ITERATIONS = 250_000;
const MIN_ITERATIONS = 100_000;
const MAX_ITERATIONS = 2_000_000;
const SALT_LENGTH = 16;
const IV_LENGTH = 12;
const BASE_HEADER_LENGTH = MAGIC_BYTES.length + 1 + 4 + SALT_LENGTH + IV_LENGTH; // 41 bytes
const MAX_HINT_BYTES = 256;

const ALLOWED_LOCAL_STORAGE_PREFIXES = [
  'qwen_',
  'ltx_',
  'steppe_',
  'universal_space_',
  'gemini_',
  'video_token_',
  'sidebar_',
];

export type StorageKeyCategory = 'credentials' | 'bookmarks_history';

function classifyStorageKey(key: string): StorageKeyCategory | null {
  if (!ALLOWED_LOCAL_STORAGE_PREFIXES.some((prefix) => key.startsWith(prefix))) {
    return null;
  }
  if (
    key === 'qwen_hf_tokens' ||
    key.startsWith('qwen_gemini_') ||
    key.startsWith('gemini_') ||
    key.endsWith('_last_working_index')
  ) {
    return 'credentials';
  }
  return 'bookmarks_history';
}

interface SerializedBlob {
  __type: 'blob';
  mimeType: string;
  base64: string;
}

interface BackupPayload {
  app: 'ai-studio';
  version: 1;
  createdAt: string;
  history: any[];
  localStorage?: Record<string, string>;
}

export interface BackupMetadata {
  version: number;
  iterations: number;
  passwordHint?: string;
}

export interface BackupResult {
  blob: Blob;
  filename: string;
  historyCount: number;
  settingsCount: number;
  passwordHint?: string;
}

export interface RestoreResult {
  historyCount: number;
  settingsCount: number;
  createdAt: string;
  mode: 'merge' | 'replace';
  restoredSettings: Record<string, string>;
}

function parseBackupHeader(rawBuffer: ArrayBuffer): {
  header: Uint8Array<ArrayBuffer>;
  version: number;
  iterations: number;
  salt: Uint8Array<ArrayBuffer>;
  iv: Uint8Array<ArrayBuffer>;
  ciphertext: Uint8Array<ArrayBuffer>;
  passwordHint?: string;
} {
  if (rawBuffer.byteLength <= BASE_HEADER_LENGTH + 16) {
    throw new Error('File backup tidak valid atau rusak.');
  }

  const bytes = new Uint8Array(rawBuffer);
  for (let i = 0; i < MAGIC_BYTES.length; i++) {
    if (bytes[i] !== MAGIC_BYTES[i]) {
      throw new Error('Format file backup tidak dikenali (bukan backup AI Studio terenkripsi).');
    }
  }

  const baseView = new DataView(bytes.buffer, bytes.byteOffset, BASE_HEADER_LENGTH);
  const version = baseView.getUint8(8);
  if (version !== FORMAT_VERSION_V1 && version !== FORMAT_VERSION_V2) {
    throw new Error(`Versi file backup (${version}) tidak didukung.`);
  }

  const iterations = baseView.getUint32(9, false);
  if (iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS) {
    throw new Error('Parameter enkripsi file backup berada di luar batas aman.');
  }

  let headerLength = BASE_HEADER_LENGTH;
  let passwordHint: string | undefined;

  if (version === FORMAT_VERSION_V2) {
    if (rawBuffer.byteLength <= BASE_HEADER_LENGTH + 2 + 16) {
      throw new Error('Header file backup tidak lengkap atau rusak.');
    }
    const hintLenView = new DataView(bytes.buffer, bytes.byteOffset + BASE_HEADER_LENGTH, 2);
    const hintByteLength = hintLenView.getUint16(0, false);
    if (hintByteLength > MAX_HINT_BYTES) {
      throw new Error('Header password hint pada file backup tidak valid.');
    }
    headerLength = BASE_HEADER_LENGTH + 2 + hintByteLength;
    if (rawBuffer.byteLength <= headerLength + 16) {
      throw new Error('File backup tidak lengkap atau rusak.');
    }
    if (hintByteLength > 0) {
      const hintBytes = bytes.slice(BASE_HEADER_LENGTH + 2, headerLength);
      const decoded = new TextDecoder().decode(hintBytes).trim();
      if (decoded) passwordHint = decoded;
    }
  }

  const header = new Uint8Array(rawBuffer.slice(0, headerLength));
  const salt = new Uint8Array(rawBuffer.slice(13, 13 + SALT_LENGTH));
  const iv = new Uint8Array(rawBuffer.slice(13 + SALT_LENGTH, BASE_HEADER_LENGTH));
  const ciphertext = new Uint8Array(rawBuffer.slice(headerLength));

  return { header, version, iterations, salt, iv, ciphertext, passwordHint };
}

export async function inspectEncryptedBackup(file: File): Promise<BackupMetadata> {
  const rawBuffer = await file.arrayBuffer();
  const parsed = parseBackupHeader(rawBuffer);
  return {
    version: parsed.version,
    iterations: parsed.iterations,
    passwordHint: parsed.passwordHint,
  };
}

function isAllowedStorageKey(key: string): boolean {
  return ALLOWED_LOCAL_STORAGE_PREFIXES.some((prefix) => key.startsWith(prefix));
}

function uint8ToBase64(bytes: Uint8Array): string {
  const CHUNK_SIZE = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const chunk = bytes.subarray(i, i + CHUNK_SIZE);
    parts.push(String.fromCharCode(...chunk));
  }
  return btoa(parts.join(''));
}

function base64ToUint8(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function serializeValue(value: any): Promise<any> {
  if (value instanceof Blob) {
    const buffer = await value.arrayBuffer();
    return {
      __type: 'blob',
      mimeType: value.type || 'application/octet-stream',
      base64: uint8ToBase64(new Uint8Array(buffer)),
    } satisfies SerializedBlob;
  }
  if (Array.isArray(value)) {
    return Promise.all(value.map((item) => serializeValue(item)));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v === undefined) continue;
      out[k] = await serializeValue(v);
    }
    return out;
  }
  return value;
}

function deserializeValue(value: any): any {
  if (Array.isArray(value)) {
    return value.map((item) => deserializeValue(item));
  }
  if (value && typeof value === 'object') {
    if (
      value.__type === 'blob' &&
      typeof value.base64 === 'string' &&
      typeof value.mimeType === 'string'
    ) {
      const bytes = base64ToUint8(value.base64);
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      return new Blob([copy], { type: value.mimeType });
    }
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = deserializeValue(v);
    }
    return out;
  }
  return value;
}

function assertWebCryptoAvailable(): SubtleCrypto {
  if (typeof window === 'undefined' || !window.crypto?.subtle) {
    throw new Error('Browser ini tidak mendukung Web Crypto API (diperlukan HTTPS atau localhost).');
  }
  return window.crypto.subtle;
}

async function deriveAesKey(
  password: string,
  salt: Uint8Array,
  iterations: number,
  usage: KeyUsage[]
): Promise<CryptoKey> {
  const subtle = assertWebCryptoAvailable();
  const encoder = new TextEncoder();
  const keyMaterial = await subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  const saltCopy = new Uint8Array(salt.byteLength);
  saltCopy.set(salt);

  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltCopy,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    {
      name: 'AES-GCM',
      length: 256,
    },
    false,
    usage
  );
}

function formatBackupFilename(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
  return `ai-studio-backup-${stamp}.aistdb`;
}

function collectAllowedLocalStorage(options: {
  includeCredentials: boolean;
  includeBookmarksHistory: boolean;
}): Record<string, string> {
  const settings: Record<string, string> = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      const category = classifyStorageKey(key);
      if (!category) continue;
      if (category === 'credentials' && !options.includeCredentials) continue;
      if (category === 'bookmarks_history' && !options.includeBookmarksHistory) continue;
      const val = localStorage.getItem(key);
      if (val !== null) {
        settings[key] = val;
      }
    }
  } catch {}
  return settings;
}

export async function createEncryptedBackup(options: {
  password: string;
  passwordHint?: string;
  includeCredentials: boolean;
  includeBookmarksHistory: boolean;
  onProgress?: (msg: string) => void;
}): Promise<BackupResult> {
  const {
    password,
    passwordHint,
    includeCredentials,
    includeBookmarksHistory,
    onProgress,
  } = options;
  if (!password || password.length < 6) {
    throw new Error('Password backup minimal 6 karakter.');
  }

  const cleanedHint = (passwordHint || '').trim();
  const encoder = new TextEncoder();
  const hintBytesRaw = cleanedHint ? encoder.encode(cleanedHint) : new Uint8Array(0);
  if (hintBytesRaw.byteLength > MAX_HINT_BYTES) {
    throw new Error('Password hint terlalu panjang (maksimal 256 byte).');
  }

  const subtle = assertWebCryptoAvailable();
  onProgress?.('Membaca database Gallery (IndexedDB)...');

  const rawHistory = await getHistory();
  const serializedHistory: any[] = [];
  for (let i = 0; i < rawHistory.length; i++) {
    if (i % 5 === 0) {
      onProgress?.(`Mengemas item ${i + 1}/${rawHistory.length}...`);
    }
    serializedHistory.push(await serializeValue(rawHistory[i]));
  }

  const shouldCollectSettings = includeCredentials || includeBookmarksHistory;
  const settings = shouldCollectSettings
    ? collectAllowedLocalStorage({ includeCredentials, includeBookmarksHistory })
    : undefined;
  const settingsCount = settings ? Object.keys(settings).length : 0;
  const now = new Date();

  const payload: BackupPayload = {
    app: 'ai-studio',
    version: 1,
    createdAt: now.toISOString(),
    history: serializedHistory,
    ...(settings ? { localStorage: settings } : {}),
  };

  onProgress?.('Mengenkripsi backup dengan AES-256-GCM...');
  const plaintext = encoder.encode(JSON.stringify(payload));
  const salt = window.crypto.getRandomValues(new Uint8Array(SALT_LENGTH));
  const iv = window.crypto.getRandomValues(new Uint8Array(IV_LENGTH));

  const headerLength = BASE_HEADER_LENGTH + 2 + hintBytesRaw.byteLength;
  const header = new Uint8Array(headerLength);
  const view = new DataView(header.buffer);
  header.set(MAGIC_BYTES, 0);
  view.setUint8(8, FORMAT_VERSION_V2);
  view.setUint32(9, DEFAULT_ITERATIONS, false);
  header.set(salt, 13);
  header.set(iv, 13 + SALT_LENGTH);
  view.setUint16(BASE_HEADER_LENGTH, hintBytesRaw.byteLength, false);
  if (hintBytesRaw.byteLength > 0) {
    header.set(hintBytesRaw, BASE_HEADER_LENGTH + 2);
  }

  const key = await deriveAesKey(password, salt, DEFAULT_ITERATIONS, ['encrypt']);
  const cipherBuffer = await subtle.encrypt(
    {
      name: 'AES-GCM',
      iv,
      additionalData: header,
      tagLength: 128,
    },
    key,
    plaintext
  );

  const combined = new Uint8Array(header.byteLength + cipherBuffer.byteLength);
  combined.set(header, 0);
  combined.set(new Uint8Array(cipherBuffer), header.byteLength);

  return {
    blob: new Blob([combined], { type: 'application/octet-stream' }),
    filename: formatBackupFilename(now),
    historyCount: serializedHistory.length,
    settingsCount,
    passwordHint: cleanedHint || undefined,
  };
}

export async function restoreEncryptedBackup(options: {
  file: File;
  password: string;
  mode: 'merge' | 'replace';
  restoreCredentials: boolean;
  restoreBookmarksHistory: boolean;
  onProgress?: (msg: string) => void;
}): Promise<RestoreResult> {
  const {
    file,
    password,
    mode,
    restoreCredentials,
    restoreBookmarksHistory,
    onProgress,
  } = options;
  if (!file) {
    throw new Error('Pilih file backup terlebih dahulu.');
  }
  if (!password) {
    throw new Error('Masukkan password untuk mendekripsi backup.');
  }

  const subtle = assertWebCryptoAvailable();
  onProgress?.('Membaca file backup...');
  const rawBuffer = await file.arrayBuffer();
  const { header, iterations, salt, iv, ciphertext } = parseBackupHeader(rawBuffer);

  onProgress?.('Mendekripsi dengan AES-256-GCM...');
  let decryptedBuffer: ArrayBuffer;
  try {
    const key = await deriveAesKey(password, salt, iterations, ['decrypt']);
    decryptedBuffer = await subtle.decrypt(
      {
        name: 'AES-GCM',
        iv,
        additionalData: header,
        tagLength: 128,
      },
      key,
      ciphertext
    );
  } catch {
    throw new Error('Gagal mendekripsi backup. Password salah atau file telah dimodifikasi/rusak.');
  }

  let parsed: BackupPayload;
  try {
    parsed = JSON.parse(new TextDecoder().decode(decryptedBuffer));
  } catch {
    throw new Error('Isi data backup tidak dapat dibaca (JSON rusak).');
  }

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    parsed.app !== 'ai-studio' ||
    !Array.isArray(parsed.history)
  ) {
    throw new Error('Struktur data di dalam file backup tidak valid.');
  }

  onProgress?.(
    mode === 'replace'
      ? 'Mengganti database Gallery...'
      : 'Menggabungkan data ke Gallery...'
  );

  if (mode === 'replace') {
    await clearHistory();
  }

  let restoredHistoryCount = 0;
  for (const rawItem of parsed.history) {
    const item = deserializeValue(rawItem);
    if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !item.id.trim()) {
      continue;
    }
    await addHistoryItem(item);
    restoredHistoryCount++;
  }

  const restoredSettings: Record<string, string> = {};
  if (
    (restoreCredentials || restoreBookmarksHistory) &&
    parsed.localStorage &&
    typeof parsed.localStorage === 'object'
  ) {
    for (const [key, val] of Object.entries(parsed.localStorage)) {
      if (typeof val !== 'string') continue;
      const category = classifyStorageKey(key);
      if (!category) continue;
      if (category === 'credentials' && !restoreCredentials) continue;
      if (category === 'bookmarks_history' && !restoreBookmarksHistory) continue;
      try {
        localStorage.setItem(key, val);
        restoredSettings[key] = val;
      } catch {}
    }
  }

  return {
    historyCount: restoredHistoryCount,
    settingsCount: Object.keys(restoredSettings).length,
    createdAt: parsed.createdAt || '',
    mode,
    restoredSettings,
  };
}

export async function resetAppDatabase(options: {
  clearGallery: boolean;
  clearCredentials: boolean;
  clearBookmarksHistory: boolean;
}): Promise<{ clearedGallery: boolean; removedSettingsCount: number }> {
  const { clearGallery, clearCredentials, clearBookmarksHistory } = options;
  if (!clearGallery && !clearCredentials && !clearBookmarksHistory) {
    throw new Error('Pilih minimal satu data yang ingin dihapus.');
  }

  if (clearGallery) {
    await clearHistory();
  }

  let removedSettingsCount = 0;
  if (clearCredentials || clearBookmarksHistory) {
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key) continue;
        const category = classifyStorageKey(key);
        if (!category) continue;
        if (category === 'credentials' && !clearCredentials) continue;
        if (category === 'bookmarks_history' && !clearBookmarksHistory) continue;
        keysToRemove.push(key);
      }
      for (const key of keysToRemove) {
        localStorage.removeItem(key);
        removedSettingsCount++;
      }
    } catch {}
  }

  return {
    clearedGallery: clearGallery,
    removedSettingsCount,
  };
}
