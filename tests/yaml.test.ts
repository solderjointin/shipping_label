import { describe, expect, it } from 'vitest';
import { parseLabelYaml, stringifyLabelYaml, TEMPLATE_YAML } from '../src/yaml';

describe('parseLabelYaml', () => {
  it('parses a full label and preserves multiline addresses', () => {
    const result = parseLabelYaml(`
title: Express
logo: assets/logo.png
consignee:
  name: Ananya Sharma
  address: |
    Line one
    Line two
shipper:
  name: Rohan Mehta
`);

    expect(result.ok).toBe(true);
    expect(result.data.title).toBe('Express');
    expect(result.data.logo).toBe('assets/logo.png');
    expect(result.data.consignee.name).toBe('Ananya Sharma');
    expect(result.data.consignee.address).toBe('Line one\nLine two\n');
    expect(result.warnings).toEqual([]);
  });

  it('reports useful warnings while still producing a usable label', () => {
    const result = parseLabelYaml('consignee:\n  name: Only Consignee\n');

    expect(result.ok).toBe(true);
    expect(result.data.title).toBe('Shipping Label');
    expect(result.data.logo).toBe('logo.png');
    expect(result.warnings).toContain('No `title` set; using "Shipping Label".');
    expect(result.warnings).toContain('No `logo` set; using "logo.png".');
    expect(result.warnings).toContain('Missing `shipper` section.');
  });

  it('returns a line and column for invalid YAML', () => {
    const result = parseLabelYaml('title: [unclosed\nconsignee:\n  name: Test\n');

    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/Line \d+, column \d+/);
  });

  it('rejects a YAML document whose top level is not an object', () => {
    const result = parseLabelYaml('- one\n- two\n');

    expect(result.ok).toBe(false);
    expect(result.error).toContain('top level must be a mapping/object');
  });

  it('treats an empty file as a blank label', () => {
    const result = parseLabelYaml('');

    expect(result.ok).toBe(true);
    expect(result.isEmpty).toBe(true);
    expect(result.warnings).toContain('YAML file is empty.');
  });
});

describe('template and serialization', () => {
  it('round-trips data through stringifyLabelYaml', () => {
    const source = parseLabelYaml(TEMPLATE_YAML);
    expect(source.ok).toBe(true);

    const text = stringifyLabelYaml({
      ...source.data,
      title: 'Round Trip',
      consignee: { ...source.data.consignee, name: 'Meera Iyer', address: 'Line one\nLine two' },
    });
    const reparsed = parseLabelYaml(text);

    expect(reparsed.ok).toBe(true);
    expect(reparsed.data.title).toBe('Round Trip');
    expect(reparsed.data.consignee.name).toBe('Meera Iyer');
    expect(reparsed.data.consignee.address.trim()).toBe('Line one\nLine two');
  });
});
