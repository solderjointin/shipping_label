import { describe, expect, it } from 'vitest';
import {
  normalizeLabelFilename,
  pdfFilenameFor,
  safeRelativePathSegments,
} from '../src/files';

describe('normalizeLabelFilename', () => {
  it('appends the yaml extension when missing', () => {
    expect(normalizeLabelFilename('order 1042')).toBe('order 1042.yaml');
  });

  it('preserves yml and normalizes uppercase extensions', () => {
    expect(normalizeLabelFilename('order-1.yml')).toBe('order-1.yml');
    expect(normalizeLabelFilename('order-1.YAML')).toBe('order-1.yaml');
  });

  it('replaces characters that are invalid in common file systems', () => {
    expect(normalizeLabelFilename('order: 10?')).toBe('order- 10.yaml');
  });

  it('rejects empty names and path separators', () => {
    expect(() => normalizeLabelFilename('   ')).toThrow('Enter a file name.');
    expect(() => normalizeLabelFilename('../order')).toThrow('File name cannot contain');
    expect(() => normalizeLabelFilename('folder/order')).toThrow('File name cannot contain');
  });
});

describe('safeRelativePathSegments', () => {
  it('normalizes nested relative paths', () => {
    expect(safeRelativePathSegments('assets\\logos\\brand.png')).toEqual([
      'assets',
      'logos',
      'brand.png',
    ]);
  });

  it('blocks paths outside the selected folder', () => {
    expect(() => safeRelativePathSegments('../logo.png')).toThrow('cannot leave');
    expect(() => safeRelativePathSegments('/tmp/logo.png')).toThrow('must be relative');
    expect(() => safeRelativePathSegments('C:\\logo.png')).toThrow('must be relative');
  });
});

describe('pdfFilenameFor', () => {
  it('uses the YAML stem and falls back to the title', () => {
    expect(pdfFilenameFor('order-1042.yaml', 'Ignored title')).toBe('order-1042.pdf');
    expect(pdfFilenameFor(null, 'Express Label')).toBe('Express Label.pdf');
    expect(pdfFilenameFor(null, '')).toBe('shipping-label.pdf');
  });
});
