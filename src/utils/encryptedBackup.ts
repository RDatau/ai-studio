import { getHistory, addHistoryItem, clearHistory } from './db';

const MAGIC_BYTES = new TextEncoder().encode('AISTDB01'); // 8 bytes
const FORMAT_VERSION_V1 = 1;
const FORMAT_VERSION_V2 = 2;
const FORMAT_VERSION_V3 = 3; // Binary chunked AES-256-GCM (no whole-DB JSON.stringify)
const DEFAULT_ITERATIONS = 250_000;
const MIN_ITERATIONS = 100_000;
const MAX_ITERATIONS = 2_000_000;
const SALT_LENGTH = 16;
const IV_LENGTH = 12;
const BASE_HEADER_LENGTH = MAGIC_BYTES.length + 1 + 4 + SALT_LENGTH + IV_LENGTH; // 41 bytes
const MAX_HINT_BYTES = 256;

const CHUNK_TYPE_SETTINGS = 0x01;
const CHUNK_TYPE_HISTORY_ITEM = 0x02;
const CHUNK_TYPE_MANIFEST = 0xff;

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

interface BinaryAttachment {
  kind: 'blob' | 'dataUrl';
  mimeType: string;
  bytes: Uint8Array<ArrayBuffer>;
}

interface ManifestPayload {
  app: 'ai-studio';
  version: 3;
  createdAt: string;
  historyCount: number;
  settingsCount: number;
}

interface LegacyBackupPayload {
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

interface ParsedHeaderInfo {
  header: Uint8Array<ArrayBuffer>;
  headerLength: number;
  version: number;
  iterations: number;
  salt: Uint8Array<ArrayBuffer>;
  iv: Uint8Array<ArrayBuffer>;
  passwordHint?: string;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function uint8ToBase64(bytes: Uint8Array): string {
  const CHUNK_SIZE = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const chunk = bytes.subarray(i, i + CHUNK_SIZE);
    parts.push(String.fromCharCode(...chunk));
  }
  return btoa(parts.join(''));
}

function base64ToUint8(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function makeChunkIv(baseIv: Uint8Array, seq: number): Uint8Array<ArrayBuffer> {
  const buffer = new ArrayBuffer(IV_LENGTH);
  const iv = new Uint8Array(buffer);
  iv.set(baseIv, 0);
  const view = new DataView(buffer);
  const tail = view.getUint32(8, false);
  view.setUint32(8, (tail ^ seq) >>> 0, false);
  return iv;
}

function makeChunkAad(header: Uint8Array, seq: number): Uint8Array<ArrayBuffer> {
  const buffer = new ArrayBuffer(header.byteLength + 4);
  const aad = new Uint8Array(buffer);
  aad.set(header, 0);
  const view = new DataView(buffer);
  view.setUint32(header.byteLength, seq >>> 0, false);
  return aad;
}

function assertWebCryptoAvailable(): SubtleCrypto {
  if (typeof window === 'undefined' || !window.crypto?.subtle) {
    throw new Error('Browser ini tidak mendukung Web Crypto API (diperlukan HTTPS atau localhost).');
  }
  return window.crypto.subtle;
}

async function deriveAesKey(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
  usage: KeyUsage[]
): Promise<CryptoKey> {
  const subtle = assertWebCryptoAvailable();
  const keyMaterial = await subtle.importKey(
    'raw',
    textEncoder.encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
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

async function parseHeaderFromFile(file: File): Promise<ParsedHeaderInfo> {
  if (file.size <= BASE_HEADER_LENGTH + 16) {
    throw new Error('File backup tidak valid atau rusak.');
  }

  const probeEnd = Math.min(file.size, BASE_HEADER_LENGTH + 2 + MAX_HINT_BYTES);
  const probeBuffer = await file.slice(0, probeEnd).arrayBuffer();
  const bytes = new Uint8Array(probeBuffer);

  for (let i = 0; i < MAGIC_BYTES.length; i++) {
    if (bytes[i] !== MAGIC_BYTES[i]) {
      throw new Error('Format file backup tidak dikenali (bukan backup AI Studio terenkripsi).');
    }
  }

  const baseView = new DataView(bytes.buffer, bytes.byteOffset, BASE_HEADER_LENGTH);
  const version = baseView.getUint8(8);
  if (
    version !== FORMAT_VERSION_V1 &&
    version !== FORMAT_VERSION_V2 &&
    version !== FORMAT_VERSION_V3
  ) {
    throw new Error(`Versi file backup (${version}) tidak didukung.`);
  }

  const iterations = baseView.getUint32(9, false);
  if (iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS) {
    throw new Error('Parameter enkripsi file backup berada di luar batas aman.');
  }

  let headerLength = BASE_HEADER_LENGTH;
  let passwordHint: string | undefined;

  if (version === FORMAT_VERSION_V2 || version === FORMAT_VERSION_V3) {
    if (file.size <= BASE_HEADER_LENGTH + 2 + 16 || probeBuffer.byteLength < BASE_HEADER_LENGTH + 2) {
      throw new Error('Header file backup tidak lengkap atau rusak.');
    }
    const hintLenView = new DataView(bytes.buffer, bytes.byteOffset + BASE_HEADER_LENGTH, 2);
    const hintByteLength = hintLenView.getUint16(0, false);
    if (hintByteLength > MAX_HINT_BYTES) {
      throw new Error('Header password hint pada file backup tidak valid.');
    }
    headerLength = BASE_HEADER_LENGTH + 2 + hintByteLength;
    if (file.size <= headerLength + 16 || probeBuffer.byteLength < headerLength) {
      throw new Error('File backup tidak lengkap atau rusak.');
    }
    if (hintByteLength > 0) {
      const hintBytes = bytes.subarray(BASE_HEADER_LENGTH + 2, headerLength);
      const decoded = textDecoder.decode(hintBytes).trim();
      if (decoded) passwordHint = decoded;
    }
  }

  const headerBuffer = probeBuffer.slice(0, headerLength);
  const header = new Uint8Array(headerBuffer);
  const salt = new Uint8Array(headerBuffer.slice(13, 13 + SALT_LENGTH));
  const iv = new Uint8Array(headerBuffer.slice(13 + SALT_LENGTH, BASE_HEADER_LENGTH));

  return { header, headerLength, version, iterations, salt, iv, passwordHint };
}

export async function inspectEncryptedBackup(file: File): Promise<BackupMetadata> {
  const parsed = await parseHeaderFromFile(file);
  return {
    version: parsed.version,
    iterations: parsed.iterations,
    passwordHint: parsed.passwordHint,
  };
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

/**
 * Extracts Blob fields and large data: URLs into raw binary attachments so they
 * are encrypted directly as bytes without base64 bloat or giant JSON strings.
 */
async function extractBinaryAttachments(
  value: any,
  attachments: BinaryAttachment[]
): Promise<any> {
  if (value instanceof Blob) {
    const buffer = await value.arrayBuffer();
    const index = attachments.length;
    attachments.push({
      kind: 'blob',
      mimeType: value.type || 'application/octet-stream',
      bytes: new Uint8Array(buffer),
    });
    return { __aistBin: index };
  }
  if (typeof value === 'string' && value.length > 4096 && value.startsWith('data:')) {
    const commaIdx = value.indexOf(',');
    if (commaIdx > 5) {
      const meta = value.slice(5, commaIdx);
      if (meta.endsWith(';base64')) {
        const mimeType = meta.slice(0, -7) || 'application/octet-stream';
        try {
          const bytes = base64ToUint8(value.slice(commaIdx + 1));
          const index = attachments.length;
          attachments.push({ kind: 'dataUrl', mimeType, bytes });
          return { __aistBin: index };
        } catch {
          return value;
        }
      }
    }
  }
  if (Array.isArray(value)) {
    const out = new Array(value.length);
    for (let i = 0; i < value.length; i++) {
      out[i] = await extractBinaryAttachments(value[i], attachments);
    }
    return out;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v === undefined) continue;
      out[k] = await extractBinaryAttachments(v, attachments);
    }
    return out;
  }
  return value;
}

function restoreBinaryAttachments(value: any, attachments: BinaryAttachment[]): any {
  if (Array.isArray(value)) {
    return value.map((item) => restoreBinaryAttachments(item, attachments));
  }
  if (value && typeof value === 'object') {
    const keys = Object.keys(value);
    if (keys.length === 1 && keys[0] === '__aistBin' && typeof value.__aistBin === 'number') {
      const att = attachments[value.__aistBin];
      if (!att) return null;
      if (att.kind === 'blob') {
        return new Blob([att.bytes], { type: att.mimeType });
      }
      return `data:${att.mimeType};base64,${uint8ToBase64(att.bytes)}`;
    }
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = restoreBinaryAttachments(v, attachments);
    }
    return out;
  }
  return value;
}

function encodeHistoryItemPlaintext(
  metaJsonBytes: Uint8Array,
  attachments: BinaryAttachment[]
): Uint8Array<ArrayBuffer> {
  let totalSize = 1 + 4 + metaJsonBytes.byteLength + 2;
  const encodedMimes: Uint8Array[] = [];
  for (const att of attachments) {
    const mimeBytes = textEncoder.encode(att.mimeType);
    encodedMimes.push(mimeBytes);
    totalSize += 1 + 2 + mimeBytes.byteLength + 4 + att.bytes.byteLength;
  }

  const buffer = new ArrayBuffer(totalSize);
  const out = new Uint8Array(buffer);
  const view = new DataView(buffer);
  let pos = 0;

  out[pos++] = CHUNK_TYPE_HISTORY_ITEM;
  view.setUint32(pos, metaJsonBytes.byteLength, false);
  pos += 4;
  out.set(metaJsonBytes, pos);
  pos += metaJsonBytes.byteLength;
  view.setUint16(pos, attachments.length, false);
  pos += 2;

  for (let i = 0; i < attachments.length; i++) {
    const att = attachments[i];
    const mimeBytes = encodedMimes[i];
    out[pos++] = att.kind === 'dataUrl' ? 1 : 0;
    view.setUint16(pos, mimeBytes.byteLength, false);
    pos += 2;
    out.set(mimeBytes, pos);
    pos += mimeBytes.byteLength;
    view.setUint32(pos, att.bytes.byteLength, false);
    pos += 4;
    out.set(att.bytes, pos);
    pos += att.bytes.byteLength;
  }

  return out;
}

function decodeHistoryItemPlaintext(plaintext: Uint8Array<ArrayBuffer>): any {
  const view = new DataView(plaintext.buffer, plaintext.byteOffset, plaintext.byteLength);
  let pos = 1; // skip chunkType

  if (pos + 4 > plaintext.byteLength) throw new Error('Chunk item backup rusak.');
  const metaLen = view.getUint32(pos, false);
  pos += 4;
  if (pos + metaLen + 2 > plaintext.byteLength) throw new Error('Metadata item backup rusak.');
  const meta = JSON.parse(textDecoder.decode(plaintext.subarray(pos, pos + metaLen)));
  pos += metaLen;

  const attachmentCount = view.getUint16(pos, false);
  pos += 2;

  const attachments: BinaryAttachment[] = [];
  for (let i = 0; i < attachmentCount; i++) {
    if (pos + 1 + 2 > plaintext.byteLength) throw new Error('Data lampiran backup rusak.');
    const kindByte = plaintext[pos++];
    const mimeLen = view.getUint16(pos, false);
    pos += 2;
    if (pos + mimeLen + 4 > plaintext.byteLength) throw new Error('MIME lampiran backup rusak.');
    const mimeType = textDecoder.decode(plaintext.subarray(pos, pos + mimeLen));
    pos += mimeLen;
    const dataLen = view.getUint32(pos, false);
    pos += 4;
    if (pos + dataLen > plaintext.byteLength) throw new Error('Byte lampiran backup terpotong.');
    const byteCopy = new Uint8Array(plaintext.buffer.slice(plaintext.byteOffset + pos, plaintext.byteOffset + pos + dataLen));
    pos += dataLen;

    attachments.push({
      kind: kindByte === 1 ? 'dataUrl' : 'blob',
      mimeType,
      bytes: byteCopy,
    });
  }

  return restoreBinaryAttachments(meta, attachments);
}

function deserializeLegacyValue(value: any): any {
  if (Array.isArray(value)) {
    return value.map((item) => deserializeLegacyValue(item));
  }
  if (value && typeof value === 'object') {
    if (
      value.__type === 'blob' &&
      typeof value.base64 === 'string' &&
      typeof value.mimeType === 'string'
    ) {
      const bytes = base64ToUint8(value.base64);
      return new Blob([bytes], { type: value.mimeType });
    }
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = deserializeLegacyValue(v);
    }
    return out;
  }
  return value;
}

async function encryptAndFrameChunk(
  subtle: SubtleCrypto,
  key: CryptoKey,
  header: Uint8Array<ArrayBuffer>,
  baseIv: Uint8Array<ArrayBuffer>,
  seq: number,
  plaintext: Uint8Array<ArrayBuffer>
): Promise<Uint8Array<ArrayBuffer>[]> {
  const iv = makeChunkIv(baseIv, seq);
  const aad = makeChunkAad(header, seq);
  const cipherBuffer = await subtle.encrypt(
    {
      name: 'AES-GCM',
      iv,
      additionalData: aad,
      tagLength: 128,
    },
    key,
    plaintext
  );
  const lenPrefix = new Uint8Array(new ArrayBuffer(4));
  new DataView(lenPrefix.buffer).setUint32(0, cipherBuffer.byteLength, false);
  return [lenPrefix, new Uint8Array(cipherBuffer)];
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
  const hintBytesRaw = cleanedHint ? textEncoder.encode(cleanedHint) : new Uint8Array(0);
  if (hintBytesRaw.byteLength > MAX_HINT_BYTES) {
    throw new Error('Password hint terlalu panjang (maksimal 256 byte).');
  }

  const subtle = assertWebCryptoAvailable();
  onProgress?.('Menyiapkan enkripsi AES-256-GCM...');

  const salt = new Uint8Array(new ArrayBuffer(SALT_LENGTH));
  const baseIv = new Uint8Array(new ArrayBuffer(IV_LENGTH));
  window.crypto.getRandomValues(salt);
  window.crypto.getRandomValues(baseIv);

  const headerLength = BASE_HEADER_LENGTH + 2 + hintBytesRaw.byteLength;
  const headerBuffer = new ArrayBuffer(headerLength);
  const header = new Uint8Array(headerBuffer);
  const view = new DataView(headerBuffer);
  header.set(MAGIC_BYTES, 0);
  view.setUint8(8, FORMAT_VERSION_V3);
  view.setUint32(9, DEFAULT_ITERATIONS, false);
  header.set(salt, 13);
  header.set(baseIv, 13 + SALT_LENGTH);
  view.setUint16(BASE_HEADER_LENGTH, hintBytesRaw.byteLength, false);
  if (hintBytesRaw.byteLength > 0) {
    header.set(hintBytesRaw, BASE_HEADER_LENGTH + 2);
  }

  const key = await deriveAesKey(password, salt, DEFAULT_ITERATIONS, ['encrypt']);
  const blobParts: BlobPart[] = [header];
  let seq = 0;

  // 1. Optional Settings Chunk (credentials and/or bookmarks & history URLs)
  const shouldCollectSettings = includeCredentials || includeBookmarksHistory;
  const settings = shouldCollectSettings
    ? collectAllowedLocalStorage({ includeCredentials, includeBookmarksHistory })
    : undefined;
  const settingsCount = settings ? Object.keys(settings).length : 0;

  if (settings && settingsCount > 0) {
    const jsonBytes = textEncoder.encode(JSON.stringify(settings));
    const settingsPlain = new Uint8Array(new ArrayBuffer(1 + jsonBytes.byteLength));
    settingsPlain[0] = CHUNK_TYPE_SETTINGS;
    settingsPlain.set(jsonBytes, 1);
    const framed = await encryptAndFrameChunk(subtle, key, header, baseIv, seq++, settingsPlain);
    blobParts.push(...framed);
  }

  // 2. Per-item Binary Gallery Chunks (no giant JSON.stringify, no base64 bloat)
  onProgress?.('Membaca database Gallery (IndexedDB)...');
  const rawHistory = await getHistory();
  for (let i = 0; i < rawHistory.length; i++) {
    onProgress?.(`Mengenkripsi item ${i + 1}/${rawHistory.length}...`);
    const attachments: BinaryAttachment[] = [];
    const strippedMeta = await extractBinaryAttachments(rawHistory[i], attachments);
    const metaJsonBytes = textEncoder.encode(JSON.stringify(strippedMeta));
    const itemPlain = encodeHistoryItemPlaintext(metaJsonBytes, attachments);
    const framed = await encryptAndFrameChunk(subtle, key, header, baseIv, seq++, itemPlain);
    blobParts.push(...framed);
  }

  // 3. Final Encrypted Manifest Chunk (detects truncation / missing records)
  const now = new Date();
  const manifest: ManifestPayload = {
    app: 'ai-studio',
    version: 3,
    createdAt: now.toISOString(),
    historyCount: rawHistory.length,
    settingsCount,
  };
  const manifestBytes = textEncoder.encode(JSON.stringify(manifest));
  const manifestPlain = new Uint8Array(new ArrayBuffer(1 + manifestBytes.byteLength));
  manifestPlain[0] = CHUNK_TYPE_MANIFEST;
  manifestPlain.set(manifestBytes, 1);
  const manifestFramed = await encryptAndFrameChunk(subtle, key, header, baseIv, seq++, manifestPlain);
  blobParts.push(...manifestFramed);

  return {
    blob: new Blob(blobParts, { type: 'application/octet-stream' }),
    filename: formatBackupFilename(now),
    historyCount: rawHistory.length,
    settingsCount,
    passwordHint: cleanedHint || undefined,
  };
}

function applyAllowedSettings(
  rawSettings: Record<string, any> | undefined,
  restoreCredentials: boolean,
  restoreBookmarksHistory: boolean
): Record<string, string> {
  const restoredSettings: Record<string, string> = {};
  if (
    (!restoreCredentials && !restoreBookmarksHistory) ||
    !rawSettings ||
    typeof rawSettings !== 'object'
  ) {
    return restoredSettings;
  }

  for (const [key, val] of Object.entries(rawSettings)) {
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

  return restoredSettings;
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
  onProgress?.('Membaca header file backup...');
  const parsedHeader = await parseHeaderFromFile(file);
  const { header, headerLength, version, iterations, salt, iv } = parsedHeader;

  const key = await deriveAesKey(password, salt, iterations, ['decrypt']);

  // Legacy v1 / v2 single-payload restore
  if (version === FORMAT_VERSION_V1 || version === FORMAT_VERSION_V2) {
    onProgress?.('Mendekripsi backup versi lama...');
    const cipherBuffer = await file.slice(headerLength).arrayBuffer();
    let decryptedBuffer: ArrayBuffer;
    try {
      decryptedBuffer = await subtle.decrypt(
        {
          name: 'AES-GCM',
          iv,
          additionalData: header,
          tagLength: 128,
        },
        key,
        cipherBuffer
      );
    } catch {
      throw new Error('Gagal mendekripsi backup. Password salah atau file telah dimodifikasi/rusak.');
    }

    let parsed: LegacyBackupPayload;
    try {
      parsed = JSON.parse(textDecoder.decode(decryptedBuffer));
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

    if (mode === 'replace') {
      await clearHistory();
    }

    let restoredHistoryCount = 0;
    for (const rawItem of parsed.history) {
      const item = deserializeLegacyValue(rawItem);
      if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !item.id.trim()) {
        continue;
      }
      await addHistoryItem(item);
      restoredHistoryCount++;
    }

    const restoredSettings = applyAllowedSettings(
      parsed.localStorage,
      restoreCredentials,
      restoreBookmarksHistory
    );

    return {
      historyCount: restoredHistoryCount,
      settingsCount: Object.keys(restoredSettings).length,
      createdAt: parsed.createdAt || '',
      mode,
      restoredSettings,
    };
  }

  // v3 Binary Chunked AES-256-GCM Restore (reads & decrypts one chunk at a time)
  let offset = headerLength;
  let seq = 0;
  let restoredHistoryCount = 0;
  let pendingSettings: Record<string, any> | undefined;
  let manifest: ManifestPayload | null = null;
  let clearedForReplace = false;

  while (offset < file.size) {
    if (offset + 4 > file.size) {
      throw new Error('File backup terpotong atau rusak.');
    }
    const lenBuf = await file.slice(offset, offset + 4).arrayBuffer();
    const cipherLen = new DataView(lenBuf).getUint32(0, false);
    offset += 4;

    if (cipherLen < 17 || offset + cipherLen > file.size) {
      throw new Error('Ukuran chunk file backup tidak valid atau file terpotong.');
    }

    const cipherChunk = await file.slice(offset, offset + cipherLen).arrayBuffer();
    offset += cipherLen;

    const chunkIv = makeChunkIv(iv, seq);
    const chunkAad = makeChunkAad(header, seq);
    seq++;

    let plainBuffer: ArrayBuffer;
    try {
      plainBuffer = await subtle.decrypt(
        {
          name: 'AES-GCM',
          iv: chunkIv,
          additionalData: chunkAad,
          tagLength: 128,
        },
        key,
        cipherChunk
      );
    } catch {
      throw new Error('Gagal mendekripsi backup. Password salah atau file telah dimodifikasi/rusak.');
    }

    const plaintext = new Uint8Array(plainBuffer);
    const chunkType = plaintext[0];

    if (chunkType === CHUNK_TYPE_SETTINGS) {
      try {
        pendingSettings = JSON.parse(textDecoder.decode(plaintext.subarray(1)));
      } catch {
        throw new Error('Data pengaturan dalam backup rusak.');
      }
      continue;
    }

    if (chunkType === CHUNK_TYPE_HISTORY_ITEM) {
      if (mode === 'replace' && !clearedForReplace) {
        onProgress?.('Membersihkan database lama...');
        await clearHistory();
        clearedForReplace = true;
      }
      const item = decodeHistoryItemPlaintext(plaintext);
      if (item && typeof item === 'object' && typeof item.id === 'string' && item.id.trim()) {
        await addHistoryItem(item);
        restoredHistoryCount++;
        if (restoredHistoryCount % 3 === 0 || restoredHistoryCount === 1) {
          onProgress?.(`Memulihkan item Gallery #${restoredHistoryCount}...`);
        }
      }
      continue;
    }

    if (chunkType === CHUNK_TYPE_MANIFEST) {
      try {
        manifest = JSON.parse(textDecoder.decode(plaintext.subarray(1)));
      } catch {
        throw new Error('Manifest file backup rusak.');
      }
      if (offset !== file.size) {
        throw new Error('File backup memiliki data tambahan yang tidak valid.');
      }
      break;
    }

    throw new Error('Tipe chunk file backup tidak dikenali.');
  }

  if (!manifest || manifest.app !== 'ai-studio' || manifest.version !== 3) {
    throw new Error('File backup tidak lengkap (manifest akhir tidak ditemukan).');
  }

  // Handle replacing an existing database when the backup itself had 0 items
  if (mode === 'replace' && !clearedForReplace) {
    await clearHistory();
  }

  const restoredSettings = applyAllowedSettings(
    pendingSettings,
    restoreCredentials,
    restoreBookmarksHistory
  );

  return {
    historyCount: restoredHistoryCount,
    settingsCount: Object.keys(restoredSettings).length,
    createdAt: manifest.createdAt || '',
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
