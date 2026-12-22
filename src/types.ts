export interface Party {
  name: string;
  company: string;
  address: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  phone: string;
  email: string;
  taxId: string;
}

export interface LabelData {
  title: string;
  logo: string;
  consignee: Party;
  shipper: Party;
}

export interface ParseResult {
  ok: boolean;
  data: LabelData;
  warnings: string[];
  error?: string;
  isEmpty: boolean;
}

export type FileKind = 'yaml' | 'image' | 'other';

export interface FileEntry {
  name: string;
  path: string;
  kind: FileKind;
}

export type DirectoryMode = 'fs-access' | 'fallback';

export interface LogoResolution {
  url: string | null;
  resolvedPath: string | null;
  requestedPath: string;
  warning?: string;
}
