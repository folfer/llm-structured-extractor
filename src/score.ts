import { SCORED_FIELDS, type Label, type ScoredField } from './schema.js';

/** Case-, accent- and punctuation-insensitive: "#48213" == "48213", "José" == "jose". */
export const normalize = (v: string | null | undefined) =>
  v == null
    ? null
    : v
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '') || null;

export const fieldMatches = (expected: Label, actual: Label, f: ScoredField) =>
  normalize(expected[f]) === normalize(actual[f]);

export type Scored = { expected: Label; actual: Label | null };

/** Invalid outputs (actual = null) count as wrong on every field. */
export function score(rows: Scored[]) {
  const n = rows.length;
  const perField = Object.fromEntries(
    SCORED_FIELDS.map((f) => [f, rows.filter((r) => r.actual && fieldMatches(r.expected, r.actual, f)).length / n]),
  ) as Record<ScoredField, number>;
  const exact = rows.filter((r) => r.actual && SCORED_FIELDS.every((f) => fieldMatches(r.expected, r.actual!, f))).length;
  const invalid = rows.filter((r) => !r.actual).length;
  return { n, perField, exactMatch: exact / n, invalidRate: invalid / n };
}
