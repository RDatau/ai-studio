import React, { useState, useRef } from 'react';
import {
  ShieldCheck,
  Download,
  Upload,
  Eye,
  EyeOff,
  CheckCircle2,
  XCircle,
  RefreshCw,
  FileKey2,
  Trash2,
  AlertTriangle,
  Lightbulb,
} from 'lucide-react';
import {
  createEncryptedBackup,
  restoreEncryptedBackup,
  inspectEncryptedBackup,
  resetAppDatabase,
  RestoreResult,
} from '../utils/encryptedBackup';

interface DatabaseBackupSectionProps {
  historyCount: number;
  onRestoreComplete: (result: RestoreResult) => Promise<void>;
  onResetComplete: (result: {
    clearedGallery: boolean;
    clearedCredentials: boolean;
    clearedBookmarksHistory: boolean;
  }) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const DatabaseBackupSection: React.FC<DatabaseBackupSectionProps> = ({
  historyCount,
  onRestoreComplete,
  onResetComplete,
}) => {
  const [activeMode, setActiveMode] = useState<'backup' | 'restore' | 'reset'>('backup');

  // Backup state
  const [backupPassword, setBackupPassword] = useState('');
  const [backupPasswordConfirm, setBackupPasswordConfirm] = useState('');
  const [backupPasswordHint, setBackupPasswordHint] = useState('');
  const [showBackupPassword, setShowBackupPassword] = useState(false);
  const [includeCredentials, setIncludeCredentials] = useState(true);
  const [includeBookmarksHistory, setIncludeBookmarksHistory] = useState(true);
  const [isBackingUp, setIsBackingUp] = useState(false);

  // Restore state
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [detectedHint, setDetectedHint] = useState<string | null>(null);
  const [restorePassword, setRestorePassword] = useState('');
  const [showRestorePassword, setShowRestorePassword] = useState(false);
  const [restoreStrategy, setRestoreStrategy] = useState<'merge' | 'replace'>('merge');
  const [restoreCredentials, setRestoreCredentials] = useState(true);
  const [restoreBookmarksHistory, setRestoreBookmarksHistory] = useState(true);
  const [isRestoring, setIsRestoring] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Reset state
  const [resetGallery, setResetGallery] = useState(true);
  const [resetCredentials, setResetCredentials] = useState(false);
  const [resetBookmarksHistory, setResetBookmarksHistory] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [isResetting, setIsResetting] = useState(false);

  // Shared status feedback
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  const handleBackup = async () => {
    setFeedback(null);
    if (backupPassword.length < 6) {
      setFeedback({ type: 'error', message: 'Password backup minimal 6 karakter.' });
      return;
    }
    if (backupPassword !== backupPasswordConfirm) {
      setFeedback({ type: 'error', message: 'Konfirmasi password tidak cocok.' });
      return;
    }

    setIsBackingUp(true);
    setStatusMessage('Menyiapkan backup...');
    try {
      const result = await createEncryptedBackup({
        password: backupPassword,
        passwordHint: backupPasswordHint,
        includeCredentials,
        includeBookmarksHistory,
        onProgress: (msg) => setStatusMessage(msg),
      });

      const url = URL.createObjectURL(result.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = result.filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1500);

      setBackupPassword('');
      setBackupPasswordConfirm('');
      setBackupPasswordHint('');
      setFeedback({
        type: 'success',
        message: `Backup terenkripsi berhasil dibuat (${result.historyCount} item Gallery${
          includeCredentials || includeBookmarksHistory ? `, ${result.settingsCount} pengaturan` : ''
        }, ${formatBytes(result.blob.size)}). Simpan password Anda dengan aman.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Gagal membuat backup terenkripsi.',
      });
    } finally {
      setIsBackingUp(false);
      setStatusMessage('');
    }
  };

  const handleRestore = async () => {
    setFeedback(null);
    if (!restoreFile) {
      setFeedback({ type: 'error', message: 'Pilih file backup (.aistdb) terlebih dahulu.' });
      return;
    }
    if (!restorePassword) {
      setFeedback({ type: 'error', message: 'Masukkan password file backup.' });
      return;
    }

    setIsRestoring(true);
    setStatusMessage('Membaca & mendekripsi file...');
    try {
      const result = await restoreEncryptedBackup({
        file: restoreFile,
        password: restorePassword,
        mode: restoreStrategy,
        restoreCredentials,
        restoreBookmarksHistory,
        onProgress: (msg) => setStatusMessage(msg),
      });

      await onRestoreComplete(result);

      setRestorePassword('');
      setRestoreFile(null);
      setDetectedHint(null);
      if (fileInputRef.current) fileInputRef.current.value = '';

      setFeedback({
        type: 'success',
        message: `Restore berhasil (${result.historyCount} item Gallery${
          result.settingsCount > 0 ? `, ${result.settingsCount} pengaturan` : ''
        }, mode: ${result.mode === 'replace' ? 'Ganti Semua' : 'Gabungkan'}).`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Gagal memulihkan database dari backup.',
      });
    } finally {
      setIsRestoring(false);
      setStatusMessage('');
    }
  };

  const handleReset = async () => {
    setFeedback(null);
    if (!resetGallery && !resetCredentials && !resetBookmarksHistory) {
      setFeedback({ type: 'error', message: 'Pilih minimal satu data yang ingin dihapus.' });
      return;
    }
    if (resetConfirmText.trim().toUpperCase() !== 'RESET') {
      setFeedback({ type: 'error', message: 'Ketik RESET untuk mengonfirmasi penghapusan database.' });
      return;
    }

    setIsResetting(true);
    setStatusMessage('Membersihkan database...');
    try {
      const result = await resetAppDatabase({
        clearGallery: resetGallery,
        clearCredentials: resetCredentials,
        clearBookmarksHistory: resetBookmarksHistory,
      });
      onResetComplete({
        clearedGallery: result.clearedGallery,
        clearedCredentials: resetCredentials,
        clearedBookmarksHistory: resetBookmarksHistory,
      });
      setResetConfirmText('');
      const parts: string[] = [];
      if (result.clearedGallery) parts.push('Gallery (IndexedDB)');
      if (resetCredentials) parts.push('Token HF & Gemini API Key');
      if (resetBookmarksHistory) parts.push('Bookmark & History URL');
      setFeedback({
        type: 'success',
        message: `Database berhasil dibersihkan: ${parts.join(', ')}.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Gagal mereset database.',
      });
    } finally {
      setIsResetting(false);
      setStatusMessage('');
    }
  };

  const isBusy = isBackingUp || isRestoring || isResetting;

  return (
    <div className="border-t border-slate-800 pt-4 space-y-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start space-x-2.5">
          <ShieldCheck className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" />
          <div>
            <div className="flex items-center flex-wrap gap-2">
              <h3 className="text-sm font-semibold text-slate-100">
                Backup & Restore Database
              </h3>
              <span className="px-2 py-0.5 text-[10px] font-mono font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 rounded-md">
                AES-256-GCM
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Enkripsi lokal di browser (PBKDF2-SHA256) untuk Gallery ({historyCount} item) dan pengaturan. Password tidak pernah disimpan.
            </p>
          </div>
        </div>
      </div>

      {/* Mode Switch */}
      <div className="grid grid-cols-3 gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800">
        <button
          type="button"
          onClick={() => {
            setActiveMode('backup');
            setFeedback(null);
          }}
          disabled={isBusy}
          className={`py-2 px-2.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
            activeMode === 'backup'
              ? 'bg-emerald-600 text-white shadow'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
          }`}
        >
          <Download className="h-3.5 w-3.5" />
          <span>Backup</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveMode('restore');
            setFeedback(null);
          }}
          disabled={isBusy}
          className={`py-2 px-2.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
            activeMode === 'restore'
              ? 'bg-purple-600 text-white shadow'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
          }`}
        >
          <Upload className="h-3.5 w-3.5" />
          <span>Restore</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveMode('reset');
            setFeedback(null);
          }}
          disabled={isBusy}
          className={`py-2 px-2.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
            activeMode === 'reset'
              ? 'bg-red-600 text-white shadow'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
          }`}
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span>Reset</span>
        </button>
      </div>

      {activeMode === 'backup' ? (
        <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-300 block mb-1">
                Password Enkripsi
              </label>
              <div className="relative">
                <input
                  type={showBackupPassword ? 'text' : 'password'}
                  value={backupPassword}
                  onChange={(e) => setBackupPassword(e.target.value)}
                  placeholder="Minimal 6 karakter"
                  autoComplete="new-password"
                  className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 pr-9 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500 transition"
                />
                <button
                  type="button"
                  onClick={() => setShowBackupPassword((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
                  aria-label={showBackupPassword ? 'Sembunyikan password' : 'Lihat password'}
                >
                  {showBackupPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-300 block mb-1">
                Konfirmasi Password
              </label>
              <input
                type={showBackupPassword ? 'text' : 'password'}
                value={backupPasswordConfirm}
                onChange={(e) => setBackupPasswordConfirm(e.target.value)}
                placeholder="Ulangi password"
                autoComplete="new-password"
                className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500 transition"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-medium text-slate-300 block mb-1">
              Password Hint <span className="text-slate-500 font-normal">(Opsional)</span>
            </label>
            <input
              type="text"
              maxLength={120}
              value={backupPasswordHint}
              onChange={(e) => setBackupPasswordHint(e.target.value)}
              placeholder="Contoh: tanggal lahir + nama panggilan hewan"
              className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500 transition"
            />
            <p className="text-[10px] text-slate-500 mt-1">
              Hint disimpan terbuka di header file agar bisa dilihat saat Restore — jangan tulis password aslinya.
            </p>
          </div>

          <div className="space-y-2">
            <label className="flex items-center space-x-2 text-xs text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeCredentials}
                onChange={(e) => setIncludeCredentials(e.target.checked)}
                className="rounded border-slate-700 bg-slate-900 text-emerald-500 focus:ring-emerald-500"
              />
              <span>Sertakan Token HF & Gemini API Key</span>
            </label>
            <label className="flex items-center space-x-2 text-xs text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeBookmarksHistory}
                onChange={(e) => setIncludeBookmarksHistory(e.target.checked)}
                className="rounded border-slate-700 bg-slate-900 text-emerald-500 focus:ring-emerald-500"
              />
              <span>Sertakan Bookmark, Space URL & History URL</span>
            </label>
          </div>

          <button
            type="button"
            onClick={handleBackup}
            disabled={isBusy}
            className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition shadow-lg shadow-emerald-600/20"
          >
            {isBackingUp ? (
              <>
                <RefreshCw className="h-4 w-4 animate-spin" />
                <span>{statusMessage || 'Mengenkripsi...'}</span>
              </>
            ) : (
              <>
                <Download className="h-4 w-4" />
                <span>Download Backup Terenkripsi (.aistdb)</span>
              </>
            )}
          </button>
        </div>
      ) : activeMode === 'restore' ? (
        <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-3">
          <div>
            <label className="text-xs font-medium text-slate-300 block mb-1.5">
              File Backup Terenkripsi
            </label>
            <label className="flex items-center justify-between gap-2 px-3 py-2.5 bg-slate-900 border border-dashed border-slate-700 hover:border-purple-500 rounded-lg cursor-pointer transition">
              <span className="flex items-center gap-2 min-w-0">
                <FileKey2 className="h-4 w-4 text-purple-400 shrink-0" />
                <span className="text-xs text-slate-300 truncate font-mono">
                  {restoreFile
                    ? `${restoreFile.name} (${formatBytes(restoreFile.size)})`
                    : 'Pilih file .aistdb...'}
                </span>
              </span>
              <span className="text-[11px] font-semibold text-purple-300 shrink-0">
                Browse
              </span>
              <input
                ref={fileInputRef}
                type="file"
                accept=".aistdb,.enc,.bin"
                className="hidden"
                onChange={async (e) => {
                  const selected = e.target.files?.[0] || null;
                  setRestoreFile(selected);
                  setDetectedHint(null);
                  setFeedback(null);
                  if (selected) {
                    try {
                      const meta = await inspectEncryptedBackup(selected);
                      setDetectedHint(meta.passwordHint || null);
                    } catch {
                      setDetectedHint(null);
                    }
                  }
                }}
              />
            </label>
          </div>

          {detectedHint && (
            <div className="px-3 py-2 bg-amber-500/10 border border-amber-500/30 rounded-lg flex items-start gap-2 text-xs text-amber-200">
              <Lightbulb className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="min-w-0 break-words">
                <span className="font-semibold text-amber-300">Password Hint: </span>
                <span>{detectedHint}</span>
              </div>
            </div>
          )}

          <div>
            <label className="text-xs font-medium text-slate-300 block mb-1">
              Password Dekripsi
            </label>
            <div className="relative">
              <input
                type={showRestorePassword ? 'text' : 'password'}
                value={restorePassword}
                onChange={(e) => setRestorePassword(e.target.value)}
                placeholder="Masukkan password saat membuat backup"
                autoComplete="current-password"
                className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 pr-9 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-purple-500 transition"
              />
              <button
                type="button"
                onClick={() => setShowRestorePassword((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
                aria-label={showRestorePassword ? 'Sembunyikan password' : 'Lihat password'}
              >
                {showRestorePassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label
              className={`flex items-start gap-2 p-2.5 rounded-lg border text-xs cursor-pointer transition ${
                restoreStrategy === 'merge'
                  ? 'bg-purple-500/10 border-purple-500/50 text-slate-100'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              <input
                type="radio"
                name="restore-strategy"
                value="merge"
                checked={restoreStrategy === 'merge'}
                onChange={() => setRestoreStrategy('merge')}
                className="mt-0.5 text-purple-500 focus:ring-purple-500"
              />
              <span>
                <strong className="block text-[11px]">Gabungkan (Merge)</strong>
                <span className="text-[10px] text-slate-400">Pertahankan item yang ada.</span>
              </span>
            </label>
            <label
              className={`flex items-start gap-2 p-2.5 rounded-lg border text-xs cursor-pointer transition ${
                restoreStrategy === 'replace'
                  ? 'bg-red-500/10 border-red-500/50 text-slate-100'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              <input
                type="radio"
                name="restore-strategy"
                value="replace"
                checked={restoreStrategy === 'replace'}
                onChange={() => setRestoreStrategy('replace')}
                className="mt-0.5 text-red-500 focus:ring-red-500"
              />
              <span>
                <strong className="block text-[11px]">Ganti Semua (Replace)</strong>
                <span className="text-[10px] text-slate-400">Hapus database lama dulu.</span>
              </span>
            </label>
          </div>

          <div className="space-y-2">
            <label className="flex items-center space-x-2 text-xs text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={restoreCredentials}
                onChange={(e) => setRestoreCredentials(e.target.checked)}
                className="rounded border-slate-700 bg-slate-900 text-purple-500 focus:ring-purple-500"
              />
              <span>Pulihkan Token HF & Gemini API Key</span>
            </label>
            <label className="flex items-center space-x-2 text-xs text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={restoreBookmarksHistory}
                onChange={(e) => setRestoreBookmarksHistory(e.target.checked)}
                className="rounded border-slate-700 bg-slate-900 text-purple-500 focus:ring-purple-500"
              />
              <span>Pulihkan Bookmark, Space URL & History URL</span>
            </label>
          </div>

          <button
            type="button"
            onClick={handleRestore}
            disabled={isBusy}
            className={`w-full py-2.5 disabled:opacity-50 text-white rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition shadow-lg ${
              restoreStrategy === 'replace'
                ? 'bg-red-600 hover:bg-red-500 shadow-red-600/20'
                : 'bg-purple-600 hover:bg-purple-500 shadow-purple-600/20'
            }`}
          >
            {isRestoring ? (
              <>
                <RefreshCw className="h-4 w-4 animate-spin" />
                <span>{statusMessage || 'Mendekripsi...'}</span>
              </>
            ) : (
              <>
                <Upload className="h-4 w-4" />
                <span>Decrypt & Restore Database</span>
              </>
            )}
          </button>
        </div>
      ) : (
        <div className="bg-red-950/20 border border-red-500/30 rounded-xl p-4 space-y-3">
          <div className="flex items-start gap-2.5 text-xs text-red-200">
            <AlertTriangle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              Tindakan ini akan menghapus data terpilih secara permanen dari browser ini. Buat <strong>Backup</strong> terlebih dahulu jika Anda masih membutuhkan datanya.
            </p>
          </div>

          <div className="space-y-2">
            <label className="flex items-center space-x-2 text-xs text-slate-200 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={resetGallery}
                onChange={(e) => setResetGallery(e.target.checked)}
                className="rounded border-slate-700 bg-slate-900 text-red-500 focus:ring-red-500"
              />
              <span>Hapus seluruh database Gallery ({historyCount} item)</span>
            </label>
            <label className="flex items-center space-x-2 text-xs text-slate-200 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={resetCredentials}
                onChange={(e) => setResetCredentials(e.target.checked)}
                className="rounded border-slate-700 bg-slate-900 text-red-500 focus:ring-red-500"
              />
              <span>Hapus Token HF & Gemini API Key</span>
            </label>
            <label className="flex items-center space-x-2 text-xs text-slate-200 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={resetBookmarksHistory}
                onChange={(e) => setResetBookmarksHistory(e.target.checked)}
                className="rounded border-slate-700 bg-slate-900 text-red-500 focus:ring-red-500"
              />
              <span>Hapus Bookmark, Space URL & History URL</span>
            </label>
          </div>

          <div>
            <label className="text-xs font-medium text-slate-300 block mb-1">
              Ketik <span className="font-mono font-bold text-red-300">RESET</span> untuk konfirmasi
            </label>
            <input
              type="text"
              value={resetConfirmText}
              onChange={(e) => setResetConfirmText(e.target.value)}
              placeholder="RESET"
              className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-100 placeholder-slate-500 focus:outline-none focus:border-red-500 transition"
            />
          </div>

          <button
            type="button"
            onClick={handleReset}
            disabled={
              isBusy ||
              (!resetGallery && !resetCredentials && !resetBookmarksHistory) ||
              resetConfirmText.trim().toUpperCase() !== 'RESET'
            }
            className="w-full py-2.5 bg-red-600 hover:bg-red-500 disabled:opacity-40 text-white rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition shadow-lg shadow-red-600/20"
          >
            {isResetting ? (
              <>
                <RefreshCw className="h-4 w-4 animate-spin" />
                <span>{statusMessage || 'Membersihkan...'}</span>
              </>
            ) : (
              <>
                <Trash2 className="h-4 w-4" />
                <span>Reset / Clean Database</span>
              </>
            )}
          </button>
        </div>
      )}

      {feedback && (
        <div
          className={`px-3 py-2.5 rounded-xl border text-xs flex items-start space-x-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-red-500/10 border-red-500/30 text-red-300'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
          ) : (
            <XCircle className="h-4 w-4 shrink-0 mt-0.5" />
          )}
          <span className="break-words">{feedback.message}</span>
        </div>
      )}
    </div>
  );
};
