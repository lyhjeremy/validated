import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadData } from '../scripts/load-data.ts';

const good = 'tests/fixtures/areas';
function broken(file: string, from: string, to: string): string[] {
  const dir = mkdtempSync(join(tmpdir(), 'validated-'));
  cpSync(good, dir, { recursive: true });
  const path = join(dir, 'sample', file);
  const text = readFileSync(path, 'utf8');
  if (!text.includes(from)) throw new Error(`fixture lacks ${from}`);
  writeFileSync(path, text.replace(from, to));
  return loadData(dir).problems;
}

describe('data validation', () => {
  it('accepts the good fixture', () => { expect(loadData(good)).toMatchObject({ problems: [], areas: [{ area: { id: 'sample' } }] }); });
  it.each([
    ['rules.yaml', 'throughMinutes: 120', 'throughMinutes: 60', 'segments[1].throughMinutes'],
    ['rules.yaml', 'totalCents: 0', 'totalCents: free', 'rates[0].segments[0].totalCents'],
    ['rules.yaml', 'evidenceIds: [sample-page]', 'evidenceIds: []', 'rates[0].evidenceIds'],
    ['rules.yaml', 'facilityId: sample-garage', 'facilityId: nowhere', 'rates[0].facilityId'],
    ['evidence.yaml', 'supports: true', 'supports: false', 'nothing supports this rule'],
    ['destinations.yaml', 'aliases', 'alias', 'alias'],
  ])('%s with "%s" broken names the file and field', (file, from, to, field) => {
    const p = broken(file, from, to).join('\n');
    expect(p).toContain(file.startsWith('evidence') ? 'rules.yaml' : file);
    expect(p).toContain(field);
  });
});

it('keeps the network, AI and place names out of the engine', async () => {
  const { readdirSync } = await import('node:fs');
  for (const f of readdirSync('shared/engine')) expect(readFileSync(join('shared/engine', f), 'utf8'), f).not.toMatch(/fetch\(|https?:|Date\.now|new Date\(\)|gemini|claude|century|grove/i);
});
