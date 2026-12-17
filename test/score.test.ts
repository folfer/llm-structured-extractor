import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Label } from '../src/schema.js';
import { normalize, score } from '../src/score.js';

const base: Label = {
  category: 'billing',
  priority: 'urgent',
  customer_name: 'José Carlos',
  order_id: '#102938',
  sentiment: 'negative',
  requested_action: 'refund',
};

describe('normalize', () => {
  it('ignores case, accents and punctuation', () => {
    expect(normalize('#102-938')).toBe(normalize('102938'));
    expect(normalize('JOSÉ  Carlos')).toBe(normalize('jose carlos'));
    expect(normalize(null)).toBeNull();
    expect(normalize('  ')).toBeNull();
  });
});

describe('score', () => {
  it('computes per-field accuracy, exact match and invalid rate', () => {
    const m = score([
      { expected: base, actual: { ...base, order_id: '102938' } }, // all correct after normalization
      { expected: base, actual: { ...base, priority: 'high' } }, // one field wrong
      { expected: base, actual: null }, // invalid JSON counts as wrong everywhere
      { expected: base, actual: { ...base, customer_name: null } },
    ]);
    expect(m.n).toBe(4);
    expect(m.perField.priority).toBe(0.5);
    expect(m.perField.customer_name).toBe(0.5);
    expect(m.perField.category).toBe(0.75);
    expect(m.exactMatch).toBe(0.25);
    expect(m.invalidRate).toBe(0.25);
  });
});

describe('dataset', () => {
  const rows = readFileSync('data/tickets.jsonl', 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));

  it('has 50+ examples with unique ids and labels that match the schema', () => {
    expect(rows.length).toBeGreaterThanOrEqual(50);
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
    for (const r of rows) expect(() => Label.parse(r.expected), r.id).not.toThrow();
  });
});
