import { readFileSync } from 'node:fs';
import { extractTicket } from './extract.js';
import { getModel } from './llm.js';

// Usage: pnpm extract "texto do ticket"   or   cat ticket.txt | pnpm extract
const text = process.argv.slice(2).join(' ').trim() || readFileSync(0, 'utf8').trim();
if (!text) {
  console.error('Usage: pnpm extract "<ticket text>"');
  process.exit(1);
}

const started = performance.now();
const res = await extractTicket(text, { model: getModel() });
const ms = Math.round(performance.now() - started);

if (!res.ok) {
  console.error(`Invalid output after ${res.attempts} attempts: ${res.error}`);
  process.exit(2);
}
console.log(JSON.stringify(res.ticket, null, 2));
console.error(`attempts=${res.attempts} tokens=${res.inputTokens}+${res.outputTokens} cost=$${res.costUsd.toFixed(6)} latency=${ms}ms`);
