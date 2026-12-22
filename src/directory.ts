import { basename, classifyFile, normalizeRelativePathKey, safeRelativePathSegments } from './files';
import type { DirectoryMode, FileEntry } from './types';

export interface DirectoryProvider {
  readonly mode: DirectoryMode;
  readonly name: string;
  readonly canWrite: boolean;
  listFiles(): Promise<FileEntry[]>;
  readText(path: string): Promise<string>;
  readBlob(path: string): Promise<Blob>;
  writeText(path: string, content: string): Promise<void>;
  writeBlob(path: string, blob: Blob): Promise<void>;
  exists(path: string): Promise<boolean>;
}

export function supportsDirectoryPicker(): boolean {
  return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';
}

export async function requestReadWritePermission(
  handle: FileSystemDirectoryHandle,
  allowPrompt: boolean,
): Promise<boolean> {
  try {
    const current = await handle.queryPermission({ mode: 'readwrite' });
    if (current === 'granted') return true;
    if (!allowPrompt) return false;
    return (await handle.requestPermission({ mode: 'readwrite' })) === 'granted';
  } catch {
    return false;
  }
}

export class FsAccessProvider implements DirectoryProvider {
  readonly mode: DirectoryMode = 'fs-access';
  readonly canWrite = true;
  readonly name: string;

  constructor(private readonly root: FileSystemDirectoryHandle) {
    this.name = root.name;
  }

  async listFiles(): Promise<FileEntry[]> {
    const entries: FileEntry[] = [];
    for await (const [name, handle] of this.root.entries()) {
      if (handle.kind !== 'file') continue;
      entries.push({ name, path: name, kind: classifyFile(name) });
    }
    return entries;
  }

  private async resolveFileHandle(path: string): Promise<FileSystemFileHandle> {
    const segments = safeRelativePathSegments(path);
    let directory = this.root;
    for (const segment of segments.slice(0, -1)) {
      directory = await directory.getDirectoryHandle(segment);
    }
    return directory.getFileHandle(segments[segments.length - 1]);
  }

  async readText(path: string): Promise<string> {
    const handle = await this.resolveFileHandle(path);
    return (await handle.getFile()).text();
  }

  async readBlob(path: string): Promise<Blob> {
    const handle = await this.resolveFileHandle(path);
    return handle.getFile();
  }

  async writeText(path: string, content: string): Promise<void> {
    await this.writeBlob(path, new Blob([content], { type: 'text/yaml;charset=utf-8' }));
  }

  async writeBlob(path: string, blob: Blob): Promise<void> {
    const segments = safeRelativePathSegments(path);
    let directory = this.root;
    for (const segment of segments.slice(0, -1)) {
      directory = await directory.getDirectoryHandle(segment, { create: true });
    }

    const fileHandle = await directory.getFileHandle(segments[segments.length - 1], {
      create: true,
    });
    const writable = await fileHandle.createWritable();
    await writable.write(blob);
    await writable.close();
  }

  async exists(path: string): Promise<boolean> {
    try {
      await this.resolveFileHandle(path);
      return true;
    } catch {
      return false;
    }
  }
}

export class FallbackProvider implements DirectoryProvider {
  readonly mode: DirectoryMode = 'fallback';
  readonly canWrite = false;

  constructor(
    private readonly files: Map<string, File>,
    readonly name: string,
  ) {}

  async listFiles(): Promise<FileEntry[]> {
    return [...this.files.keys()]
      .map((path) => ({
        name: basename(path),
        path,
        kind: classifyFile(basename(path)),
      }))
      .sort((a, b) => a.path.localeCompare(b.path));
  }

  async readText(path: string): Promise<string> {
    return (await this.readBlob(path)).text();
  }

  async readBlob(path: string): Promise<Blob> {
    const key = normalizeRelativePathKey(path);
    const file = this.files.get(key);
    if (!file) {
      throw new Error(`File "${key}" was not found in the selected files.`);
    }
    return file;
  }

  async writeText(path: string, content: string): Promise<void> {
    await this.writeBlob(path, new Blob([content], { type: 'text/yaml;charset=utf-8' }));
  }

  async writeBlob(path: string, blob: Blob): Promise<void> {
    const key = normalizeRelativePathKey(path);
    const filename = basename(key);
    this.files.set(
      key,
      new File([blob], filename, { type: blob.type, lastModified: Date.now() }),
    );
    downloadBlob(blob, filename);
  }

  async exists(path: string): Promise<boolean> {
    try {
      return this.files.has(normalizeRelativePathKey(path));
    } catch {
      return false;
    }
  }
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function downloadBlobFile(blob: Blob, filename: string): void {
  downloadBlob(blob, filename);
}

export function createFallbackProvider(fileList: FileList | File[]): FallbackProvider {
  const files = Array.from(fileList);
  const entries = new Map<string, File>();
  let rootName: string | null = null;
  let rootsConflict = false;

  for (const file of files) {
    const rawPath =
      (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    const parts = rawPath.replace(/\\/g, '/').split('/').filter(Boolean);

    let root: string | null = null;
    let relativeParts = parts;
    if (parts.length > 1) {
      root = parts[0];
      relativeParts = parts.slice(1);
      if (rootName === null) {
        rootName = root;
      } else if (rootName !== root) {
        rootsConflict = true;
      }
    }

    const relativePath = relativeParts.join('/') || file.name;
    try {
      entries.set(normalizeRelativePathKey(relativePath), file);
    } catch {
      entries.set(file.name, file);
    }
  }

  return new FallbackProvider(
    entries,
    rootName && !rootsConflict ? rootName : 'Selected folder',
  );
}

const DB_NAME = 'shipping-label-studio';
const STORE_NAME = 'directory-handles';
const LAST_DIRECTORY_KEY = 'last-directory';

function openHandleDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable.'));
      return;
    }

    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Unable to open IndexedDB.'));
  });
}

export async function saveDirectoryHandle(handle: FileSystemDirectoryHandle): Promise<void> {
  try {
    const database = await openHandleDatabase();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      transaction.objectStore(STORE_NAME).put(handle, LAST_DIRECTORY_KEY);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('Unable to save folder handle.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('Unable to save folder handle.'));
    });
    database.close();
  } catch {
    // Remembering the last folder is optional.
  }
}

export async function loadDirectoryHandle(): Promise<FileSystemDirectoryHandle | null> {
  try {
    const database = await openHandleDatabase();
    const result = await new Promise<FileSystemDirectoryHandle | null>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readonly');
      const request = transaction.objectStore(STORE_NAME).get(LAST_DIRECTORY_KEY);
      request.onsuccess = () => resolve((request.result as FileSystemDirectoryHandle | undefined) ?? null);
      request.onerror = () => reject(request.error ?? new Error('Unable to read folder handle.'));
    });
    database.close();
    return result;
  } catch {
    return null;
  }
}
