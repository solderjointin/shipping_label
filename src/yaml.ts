import { parse, stringify } from 'yaml';
import type { LabelData, ParseResult, Party } from './types';

export const PARTY_FIELDS: readonly (keyof Party)[] = [
  'name',
  'company',
  'address',
  'city',
  'state',
  'postalCode',
  'country',
  'phone',
  'email',
  'taxId',
];

export const TEMPLATE_YAML = `# Shipping label template. One label per YAML file.
# Set "logo" to an image path relative to the selected folder.
title: "Shipping Label"
logo: "logo.png"

consignee:
  name: ""
  company: ""
  address: ""
  city: ""
  state: ""
  postalCode: ""
  country: ""
  phone: ""
  email: ""
  taxId: ""

shipper:
  name: ""
  company: ""
  address: ""
  city: ""
  state: ""
  postalCode: ""
  country: ""
  phone: ""
  email: ""
  taxId: ""
`;

export function emptyParty(): Party {
  return {
    name: '',
    company: '',
    address: '',
    city: '',
    state: '',
    postalCode: '',
    country: '',
    phone: '',
    email: '',
    taxId: '',
  };
}

export function emptyLabel(): LabelData {
  return {
    title: 'Shipping Label',
    logo: 'logo.png',
    consignee: emptyParty(),
    shipper: emptyParty(),
  };
}

export function isPartyEmpty(party: Party): boolean {
  return PARTY_FIELDS.every((field) => party[field].trim() === '');
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toText(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) {
    return value
      .map((item) => toText(item))
      .filter((item) => item !== '')
      .join('\n');
  }
  return '';
}

function readParty(raw: unknown, sectionName: string, warnings: string[]): Party {
  const party = emptyParty();
  if (raw == null) {
    warnings.push(`Missing \`${sectionName}\` section.`);
    return party;
  }
  if (!isPlainObject(raw)) {
    warnings.push(`\`${sectionName}\` should be a mapping/object.`);
    return party;
  }

  for (const field of PARTY_FIELDS) {
    const value = raw[field];
    if (value == null) continue;
    if (
      typeof value !== 'string' &&
      typeof value !== 'number' &&
      typeof value !== 'boolean' &&
      !Array.isArray(value)
    ) {
      warnings.push(`\`${sectionName}.${field}\` should be text; it was ignored.`);
      continue;
    }
    party[field] = toText(value);
  }

  return party;
}

export function parseLabelYaml(source: string): ParseResult {
  let parsed: unknown;
  try {
    parsed = parse(source);
  } catch (error) {
    const parseError = error as Error & {
      linePos?: Array<{ line: number; col: number }>;
    };
    const position = parseError.linePos?.[0];
    const message = position
      ? `Line ${position.line}, column ${position.col}: ${parseError.message}`
      : parseError.message || String(error);

    return {
      ok: false,
      data: emptyLabel(),
      warnings: [],
      error: message,
      isEmpty: false,
    };
  }

  if (parsed == null) {
    return {
      ok: true,
      data: emptyLabel(),
      warnings: ['YAML file is empty.'],
      isEmpty: true,
    };
  }

  if (!isPlainObject(parsed)) {
    return {
      ok: false,
      data: emptyLabel(),
      warnings: [],
      error: 'The YAML top level must be a mapping/object.',
      isEmpty: false,
    };
  }

  const warnings: string[] = [];
  const title = toText(parsed.title).trim();
  if (!title) {
    warnings.push('No `title` set; using "Shipping Label".');
  }

  const logo = toText(parsed.logo).trim();
  if (!logo) {
    warnings.push('No `logo` set; using "logo.png".');
  }

  const data: LabelData = {
    title: title || 'Shipping Label',
    logo: logo || 'logo.png',
    consignee: readParty(parsed.consignee, 'consignee', warnings),
    shipper: readParty(parsed.shipper, 'shipper', warnings),
  };

  return {
    ok: true,
    data,
    warnings,
    isEmpty: false,
  };
}

export function stringifyLabelYaml(data: LabelData): string {
  const output = stringify(
    {
      title: data.title,
      logo: data.logo,
      consignee: { ...data.consignee },
      shipper: { ...data.shipper },
    },
    { lineWidth: 0 },
  );

  return output.endsWith('\n') ? output : `${output}\n`;
}
