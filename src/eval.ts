import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { extractTicket, type ExtractResult } from './extract.js';
import { getModel, providerOptions } from './llm.js';
import { Label, SCORED_FIELDS } from './schema.js';
import { fieldMatches, score } from './score.js';

const { values: args } = parseArgs({
  options: {
    data: { type: 'string', default: 'data/tickets.jsonl' },
    limit: { type: 'string' },
    concurrency: { type: 'string', default: '8' },
    out: { type: 'string', default: 'results/latest.json' },
  },
});

type Example = { id: string; text: string; expected: Label };
const examples: Example[] = readFileSync(args.data, 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((line) => JSON.parse(line))
  .slice(0, args.limit ? Number(args.limit) : undefined);

const model = getModel();
const modelId = typeof model === 'string' ? model : `${model.provider}:${model.modelId}`;

// ponytail: tiny worker pool, enough for a few hundred examples
async function mapPool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: n }, worker));
  return out;
}

const started = Date.now();
const runs = await mapPool(examples, Number(args.concurrency), async (ex) => {
  const t0 = performance.now();
  const res: ExtractResult = await extractTicket(ex.text, { model });
  process.stderr.write(res.ok ? '.' : 'x');
  return { ex, res, latencyMs: Math.round(performance.now() - t0) };
});
process.stderr.write('\n');

const metrics = score(runs.map(({ ex, res }) => ({ expected: ex.expected, actual: res.ok ? res.ticket : null })));
const sum = (f: (r: (typeof runs)[number]) => number) => runs.reduce((a, r) => a + f(r), 0);
const latencies = runs.map((r) => r.latencyMs).sort((a, b) => a - b);
const summary = {
  date: new Date().toISOString().slice(0, 10),
  model: modelId,
  thinking: providerOptions.deepseek.thinking.type,
  ...metrics,
  firstTryInvalidRate: runs.filter((r) => !r.res.ok || r.res.attempts > 1).length / runs.length,
  totalCostUsd: sum((r) => r.res.costUsd),
  costPer1kTicketsUsd: (sum((r) => r.res.costUsd) / runs.length) * 1000,
  tokens: { input: sum((r) => r.res.inputTokens), output: sum((r) => r.res.outputTokens) },
  latencyMs: { p50: latencies[Math.floor(latencies.length / 2)], p95: latencies[Math.floor(latencies.length * 0.95)] },
  wallClockS: Math.round((Date.now() - started) / 1000),
};

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
console.log(`\n${summary.model} (thinking ${summary.thinking}) on ${metrics.n} examples\n`);
console.table(Object.fromEntries(SCORED_FIELDS.map((f) => [f, { accuracy: pct(metrics.perField[f]) }])));
console.log(`exact match (all 6 fields): ${pct(metrics.exactMatch)}`);
console.log(`invalid JSON after retries: ${pct(metrics.invalidRate)} (needed a retry: ${pct(summary.firstTryInvalidRate)})`);
console.log(`cost: $${summary.totalCostUsd.toFixed(4)} total, $${summary.costPer1kTicketsUsd.toFixed(3)} per 1k tickets`);
console.log(`latency p50 ${summary.latencyMs.p50} ms, p95 ${summary.latencyMs.p95} ms\n`);

type ErrorRow = { id: string; field: string; expected: string | null; got: string | null };
const errors = runs.flatMap(({ ex, res }): ErrorRow[] =>
  res.ok
    ? SCORED_FIELDS.filter((f) => !fieldMatches(ex.expected, res.ticket, f)).map((f) => ({
        id: ex.id,
        field: f,
        expected: ex.expected[f],
        got: res.ticket[f],
      }))
    : [{ id: ex.id, field: 'INVALID', expected: null, got: res.error }],
);
if (errors.length) console.table(errors);

mkdirSync('results', { recursive: true });
writeFileSync(
  args.out,
  JSON.stringify({ summary, errors, predictions: runs.map(({ ex, res, latencyMs }) => ({ id: ex.id, latencyMs, ...res })) }, null, 2) + '\n',
);
console.log(`wrote ${args.out}`);
