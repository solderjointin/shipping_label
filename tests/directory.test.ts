import { describe, expect, it } from 'vitest';
import {
  createFallbackProvider,
  FallbackProvider,
  FsAccessProvider,
} from '../src/directory';

class FakeWritable {
  private parts: BlobPart[] = [];

  constructor(private readonly onChange: (blob: Blob) => void) {}

  async write(data: BlobPart): Promise<void> {
    this.parts = [data];
  }

  async close(): Promise<void> {
    this.onChange(new Blob(this.parts));
  }
}

class FakeFileHandle {
  readonly kind = 'file';
  content: Blob;

  constructor(
    readonly name: string,
    content: Blob | string,
  ) {
    this.content = typeof content === 'string' ? new Blob([content]) : content;
  }

  async getFile(): Promise<File> {
    return new File([this.content], this.name, { type: this.content.type });
  }

  async createWritable(): Promise<FakeWritable> {
    return new FakeWritable((blob) => {
      this.content = blob;
    });
  }
}

class FakeDirectoryHandle {
  readonly kind = 'directory';
  readonly children = new Map<string, FakeDirectoryHandle | FakeFileHandle>();

  constructor(readonly name: string) {}

  async getFileHandle(name: string, options?: { create?: boolean }): Promise<FakeFileHandle> {
    const existing = this.children.get(name);
    if (existing instanceof FakeFileHandle) return existing;
    if (existing) throw new Error(`${name} is a directory`);
    if (!options?.create) throw new Error(`File not found: ${name}`);
    const file = new FakeFileHandle(name, '');
    this.children.set(name, file);
    return file;
  }

  async getDirectoryHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<FakeDirectoryHandle> {
    const existing = this.children.get(name);
    if (existing instanceof FakeDirectoryHandle) return existing;
    if (existing) throw new Error(`${name} is a file`);
    if (!options?.create) throw new Error(`Directory not found: ${name}`);
    const directory = new FakeDirectoryHandle(name);
    this.children.set(name, directory);
    return directory;
  }

  async *entries(): AsyncGenerator<[string, FakeDirectoryHandle | FakeFileHandle]> {
    for (const entry of this.children.entries()) yield entry;
  }
}

describe('FsAccessProvider', () => {
  it('lists top-level files and reads nested logo paths', async () => {
    const root = new FakeDirectoryHandle('labels');
    root.children.set('sample.yaml', new FakeFileHandle('sample.yaml', 'title: Sample\n'));
    const assets = new FakeDirectoryHandle('assets');
    assets.children.set('brand.png', new FakeFileHandle('brand.png', new Blob(['png'])));
    root.children.set('assets', assets);

    const provider = new FsAccessProvider(root as unknown as FileSystemDirectoryHandle);
    expect(provider.name).toBe('labels');
    expect(provider.mode).toBe('fs-access');

    const files = await provider.listFiles();
    expect(files).toEqual([{ name: 'sample.yaml', path: 'sample.yaml', kind: 'yaml' }]);
    expect(await provider.readText('sample.yaml')).toBe('title: Sample\n');
    expect(await provider.exists('assets/brand.png')).toBe(true);
    expect((await provider.readBlob('assets/brand.png')).size).toBe(3);
  });

  it('writes new files and nested blobs into the directory', async () => {
    const root = new FakeDirectoryHandle('labels');
    const provider = new FsAccessProvider(root as unknown as FileSystemDirectoryHandle);

    await provider.writeText('order-1.yaml', 'title: Order\n');
    expect(await provider.exists('order-1.yaml')).toBe(true);
    expect(await provider.readText('order-1.yaml')).toBe('title: Order\n');

    await provider.writeBlob('assets/logo.png', new Blob(['image-bytes']));
    expect(await provider.exists('assets/logo.png')).toBe(true);
    expect((await provider.readBlob('assets/logo.png')).size).toBe(11);
  });

  it('does not allow traversal outside the selected directory', async () => {
    const root = new FakeDirectoryHandle('labels');
    const provider = new FsAccessProvider(root as unknown as FileSystemDirectoryHandle);

    expect(await provider.exists('../outside.yaml')).toBe(false);
    await expect(provider.readText('/etc/passwd')).rejects.toThrow('must be relative');
  });
});

function fileWithRelativePath(name: string, content: string, relativePath: string): File {
  const file = new File([content], name);
  Object.defineProperty(file, 'webkitRelativePath', { value: relativePath });
  return file;
}

describe('fallback directory provider', () => {
  it('strips the selected directory root and resolves nested files', async () => {
    const files = [
      fileWithRelativePath('sample-label.yaml', 'title: Sample\n', 'my-labels/sample-label.yaml'),
      fileWithRelativePath('logo.png', 'logo-bytes', 'my-labels/logo.png'),
      fileWithRelativePath('brand.png', 'nested-logo', 'my-labels/assets/brand.png'),
    ];

    const provider = createFallbackProvider(files);
    expect(provider).toBeInstanceOf(FallbackProvider);
    expect(provider.mode).toBe('fallback');
    expect(provider.name).toBe('my-labels');
    expect(await provider.readText('sample-label.yaml')).toBe('title: Sample\n');
    expect(await provider.exists('logo.png')).toBe(true);
    expect(await provider.exists('assets/brand.png')).toBe(true);
    expect(await provider.readText('assets/brand.png')).toBe('nested-logo');

    const entries = await provider.listFiles();
    expect(entries.map((entry) => entry.path)).toEqual([
      'assets/brand.png',
      'logo.png',
      'sample-label.yaml',
    ]);
  });
});
