import type { FileKind } from './types';

const YAML_EXTENSION = /\.ya?ml$/i;
const IMAGE_EXTENSION = /\.(png|jpe?g|webp|gif|bmp|svg|avif)$/i;
const INVALID_FILENAME_CHARS = /[\u0000-\u001f<>:"|?*]/g;

export function isYamlFile(name: string): boolean {
  return YAML_EXTENSION.test(name);
}

export function isImageFile(name: string): boolean {
  return IMAGE_EXTENSION.test(name);
}

export function classifyFile(name: string): FileKind {
  if (isYamlFile(name)) return 'yaml';
  if (isImageFile(name)) return 'image';
  return 'other';
}

export function basename(path: string): string {
  const normalized = path.replace(/\\/g, '/');
  const segments = normalized.split('/').filter(Boolean);
  return segments[segments.length - 1] ?? normalized;
}

export function normalizeLabelFilename(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('Enter a file name.');
  }
  if (/[\\/]/.test(trimmed)) {
    throw new Error('File name cannot contain / or \\.');
  }

  const extensionMatch = trimmed.match(/\.(ya?ml)$/i);
  const extension = extensionMatch
    ? extensionMatch[1].toLowerCase() === 'yml'
      ? '.yml'
      : '.yaml'
    : '.yaml';
  const stem = extensionMatch ? trimmed.slice(0, -extensionMatch[0].length) : trimmed;
  const cleaned = stem
    .replace(INVALID_FILENAME_CHARS, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s-]+|[.\s-]+$/g, '')
    .trim();

  if (!cleaned) {
    throw new Error('Enter a valid file name.');
  }

  return `${cleaned}${extension}`;
}

export function safeRelativePathSegments(rawPath: string): string[] {
  const trimmed = rawPath.trim();
  if (!trimmed) {
    throw new Error('Logo path is empty.');
  }

  const normalized = trimmed.replace(/\\/g, '/');
  if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) {
    throw new Error('Logo path must be relative to the selected folder.');
  }

  const segments = normalized.split('/').filter((segment) => segment !== '' && segment !== '.');
  if (segments.length === 0) {
    throw new Error('Logo path is empty.');
  }
  if (segments.some((segment) => segment === '..')) {
    throw new Error('Logo path cannot leave the selected folder.');
  }

  return segments;
}

export function normalizeRelativePathKey(rawPath: string): string {
  return safeRelativePathSegments(rawPath).join('/');
}

export function pdfFilenameFor(labelFilename: string | null, title: string): string {
  const source = labelFilename?.replace(/\.(ya?ml)$/i, '') || title.trim() || 'shipping-label';
  const cleaned = source
    .replace(/[\u0000-\u001f<>:"/\\|?*]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s-]+|[.\s-]+$/g, '')
    .trim();

  return `${cleaned || 'shipping-label'}.pdf`;
}
