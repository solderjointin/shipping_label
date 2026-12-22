import type { DirectoryProvider } from './directory';
import { normalizeRelativePathKey } from './files';
import type { LogoResolution } from './types';

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Unable to read image.'));
    reader.readAsDataURL(blob);
  });
}

function ensureImageLoads(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve();
    image.onerror = () => reject(new Error('the file is not a readable image'));
    image.src = url;
  });
}

export class LogoStore {
  private provider: DirectoryProvider | null = null;
  private readonly cache = new Map<string, string | null>();

  setProvider(provider: DirectoryProvider | null): void {
    this.provider = provider;
    this.cache.clear();
  }

  clearCache(): void {
    this.cache.clear();
  }

  async resolve(requestedPath: string): Promise<LogoResolution> {
    const requested = requestedPath.trim() || 'logo.png';
    const provider = this.provider;

    if (!provider) {
      return { url: null, resolvedPath: null, requestedPath: requested };
    }

    const warnings: string[] = [];
    const candidates: string[] = [];
    let requestedKey: string | null = null;
    try {
      requestedKey = normalizeRelativePathKey(requested);
      candidates.push(requestedKey);
    } catch (error) {
      warnings.push((error as Error).message);
    }
    if (!candidates.includes('logo.png')) {
      candidates.push('logo.png');
    }

    const resolvedResult = (url: string, candidate: string): LogoResolution => {
      const combined = [...warnings];
      if (requestedKey && candidate !== requestedKey && requestedKey !== 'logo.png') {
        combined.push(`Logo "${requested}" was not found; using "${candidate}" instead.`);
      }
      return {
        url,
        resolvedPath: candidate,
        requestedPath: requested,
        warning: combined.length ? combined.join(' ') : undefined,
      };
    };

    for (const candidate of candidates) {
      if (this.cache.has(candidate)) {
        const cached = this.cache.get(candidate);
        if (cached) return resolvedResult(cached, candidate);
        continue;
      }

      if (!(await provider.exists(candidate))) {
        this.cache.set(candidate, null);
        continue;
      }

      try {
        const blob = await provider.readBlob(candidate);
        const url = await blobToDataUrl(blob);
        await ensureImageLoads(url);
        this.cache.set(candidate, url);
        return resolvedResult(url, candidate);
      } catch (error) {
        this.cache.set(candidate, null);
        warnings.push(`Could not load logo "${candidate}": ${(error as Error).message}.`);
      }
    }

    const missingMessage =
      requested.toLowerCase() === 'logo.png'
        ? 'Logo "logo.png" was not found in the selected folder.'
        : `Logo "${requested}" was not found in the selected folder (also tried "logo.png").`;
    const warning = warnings.length ? `${warnings.join(' ')} ${missingMessage}` : missingMessage;

    return {
      url: null,
      resolvedPath: null,
      requestedPath: requested,
      warning,
    };
  }
}
