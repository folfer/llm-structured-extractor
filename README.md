# LLM Structured Extractor
> Turns Brazilian Portuguese customer-support tickets into validated JSON with an LLM, Zod and a reproducible eval.

[![CI](https://github.com/folfer/llm-structured-extractor/actions/workflows/ci.yml/badge.svg)](https://github.com/folfer/llm-structured-extractor/actions/workflows/ci.yml) ![License: MIT](https://img.shields.io/badge/license-MIT-blue) ![TypeScript](https://img.shields.io/badge/TypeScript-3178C6)

## What this demonstrates

- **Structured output with a schema contract**: Vercel AI SDK 7 `generateText` + `Output.object()` with a Zod schema. The labeling rules live in the schema descriptions.
- **A validate-and-retry loop**: if the JSON doesn't parse or doesn't match the schema, the validation error goes back to the model, up to 2 more times.
- **An eval harness, not vibes**: 60 labeled tickets, per-field accuracy, exact-match rate, invalid-JSON rate, cost and latency, with every prediction saved to `results/`.
- **Cost awareness**: token usage × configurable price per call, so cost per 1k tickets is a number you can track.
- **Provider-agnostic**: DeepSeek by default; OpenAI, Anthropic or local Ollama through env vars.

## Architecture

```mermaid
flowchart LR
  T[Ticket text PT-BR] --> X[extractTicket]
  X -->|instructions + Zod schema| M[(LLM<br/>deepseek-flash)]
  M -->|JSON| V{Zod valid?}
  V -->|yes| J[Typed Ticket]
  V -->|no, retries left| F[Send validation error back] --> M
  V -->|no, budget spent| E[ok: false]
  D[data/tickets.jsonl<br/>60 labeled] --> EV[eval.ts] --> X
  EV --> R[results/*.json<br/>accuracy · invalid % · cost · latency]
```

## Quick start

```bash
pnpm install
cp .env.example .env            # set DEEPSEEK_API_KEY (loaded via --env-file)

pnpm extract "Fui cobrado duas vezes pelo pedido 102938. Quero o estorno. Rafael"
pnpm eval                        # all 60 examples, writes results/latest.json
pnpm eval --limit 10 --concurrency 4

pnpm test && pnpm typecheck      # offline, no API key needed
```

Example output:

```json
{
  "category": "billing",
  "priority": "urgent",
  "customer_name": "Rafael",
  "order_id": "102938",
  "sentiment": "negative",
  "requested_action": "refund",
  "summary": "Cliente foi cobrado duas vezes no cartão pela mesma compra (R$ 349,90 cada) e pede estorno."
}
attempts=1 tokens=868+68 cost=$0.000342 latency=1577ms
```

## Configuration

| Variable | Default | Description |
|---|---|---|
| `LLM_PROVIDER` | `deepseek` | `deepseek` \| `openai` \| `anthropic` \| `ollama` |
| `LLM_MODEL` | `deepseek-flash` | Required for providers other than DeepSeek |
| `DEEPSEEK_API_KEY` / `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` | – | Key for the chosen provider |
| `OLLAMA_BASE_URL` | `http://localhost:11434/v1` | Local Ollama (OpenAI-compatible endpoint) |
| `LLM_THINKING` | `disabled` | DeepSeek only: `enabled` turns on thinking mode |
| `PRICE_INPUT_PER_MTOK` | `0.30` | USD per 1M uncached input tokens |
| `PRICE_CACHED_INPUT_PER_MTOK` | `0.006` | USD per 1M cached input tokens |
| `PRICE_OUTPUT_PER_MTOK` | `1.20` | USD per 1M output tokens |

The price defaults are DeepSeek's `deepseek-flash` **peak-hour** list prices as of 2026-12-17. Off-peak is half that. Change them when you switch models.

## How it works

| File | Role |
|---|---|
| `src/schema.ts` | Zod schema. Enums for `category`, `priority`, `sentiment`, `requested_action`; nullable `customer_name` and `order_id`; free-text `summary`. The `.describe()` texts are the labeling guide. |
| `src/extract.ts` | One `generateText` call with `Output.object({ schema })`. On `NoObjectGeneratedError` it appends the bad answer and the validation error to the conversation and asks again. Returns `ok: false` instead of throwing once the retry budget is spent, so the eval can count it. |
| `src/llm.ts` | Picks the provider from env, turns DeepSeek thinking off by default, computes cost from `usage`. |
| `src/score.ts` | Compares fields after normalizing them (case, accents, punctuation: `#48213` = `48213`). Invalid outputs count as wrong on every field. |
| `src/eval.ts` | Runs the dataset with a small worker pool, then prints per-field accuracy, exact match, invalid rate, cost and p50/p95 latency, plus a table of every miss. |
| `data/tickets.jsonl` | 60 **synthetic** tickets written for this project (emails, chat messages, typos, all-caps rants, a lawyer writing for a client) with hand labels. No real customer data. |

On DeepSeek, the provider sends the JSON schema inside the system prompt and uses JSON mode. It doesn't do constrained decoding. That is why the Zod validation and retry loop are there: they make the output contract hold no matter which provider sits behind it. The retry path is covered by the offline tests with a mocked model.

## Results

Run on **2026-12-17**, `deepseek-flash` (DeepSeek-V4.1-Flash), 60 tickets, concurrency 8. Cost uses peak-hour list prices.

| Metric | thinking **off** (default) | thinking **on** |
|---|---|---|
| category | 91.7% | **100.0%** |
| priority | 86.7% | **93.3%** |
| customer_name | 100.0% | 100.0% |
| order_id | 100.0% | 100.0% |
| sentiment | **91.7%** | 88.3% |
| requested_action | 98.3% | **100.0%** |
| Exact match (all 6 fields) | 76.7% | **81.7%** |
| Invalid JSON after retries | 0.0% | 0.0% |
| Needed a retry | 0.0% | 0.0% |
| Tokens (in / out) | 53,045 / 4,324 | 54,545 / 19,281 |
| Total cost | $0.0095 | $0.0282 |
| Cost per 1k tickets | **$0.16** | $0.47 |
| Latency p50 / p95 | **924 / 1,075 ms** | 2,030 / 5,497 ms |

Full predictions and misses: [`results/latest.json`](results/latest.json) and [`results/thinking-enabled.json`](results/thinking-enabled.json).

What the misses show:

- **Extraction is solved, judgment isn't.** Names and order IDs were 100% in both modes, including the traps: a protocol number that isn't an order ID, and a lawyer signing on behalf of the customer. Every miss is on a judgment field (`priority`, `sentiment`, `category`).
- **Thinking fixes category and action, not tone.** With thinking on, every `category` miss went away (charged-after-cancellation is `billing`, not `cancellation`). In exchange the model reads more polite-but-firm messages as `negative`. Many of those are honestly debatable labels.
- **Trade-off:** thinking costs about 3× more and is about 2× slower at p50 (5× at p95) for +5 points of exact match. For a triage queue, thinking off plus a human fixing the priority is probably the better deal.
- The model never produced invalid JSON in these 120 calls, so the retry loop is insurance here, not something that moved the numbers.

## Where this breaks

- **Optimistic dataset.** The same person wrote the tickets, the labeling rules and the labels. Real tickets are messier: longer threads, quoted replies, attachments. Expect lower numbers on real data.
- **60 examples is small.** One ticket is 1.7 points, so ±5 points between runs or models is noise. There is a single labeler and no inter-annotator agreement.
- **`summary` isn't scored.** Free text needs human review or an LLM-as-judge with its own validation.
- **Non-determinism.** Thinking mode ignores temperature, so reruns can move a few points.
- **PII and LGPD.** Tickets carry names, phones and order numbers. Sending them to a third-party API needs a legal basis and a data processing agreement. For sensitive workloads, use `LLM_PROVIDER=ollama` or redact first.
- **Prices change.** Cost is tokens × the configured price, not the provider's invoice.

## Next step (not implemented): NF-e / boleto extraction

A Brazil-specific variant with deterministic checks layered on the LLM output:
- **NF-e**: extract the 44-digit *chave de acesso* and validate its mod-11 check digit, plus CNPJ check digits, issue date and total.
- **Boleto**: extract the *linha digitável* and validate its mod-10 field digits and mod-11 general digit, then derive the amount and due date from the barcode and compare them with what the LLM read.

The pattern is the same as here (schema → validate → retry with the error), with `z.string().refine(checkDigitOk)` doing real validation instead of just shape checks.

## Project structure

```
├── data/tickets.jsonl      # 60 synthetic labeled tickets (PT-BR)
├── results/                # eval outputs committed as evidence
├── src/
│   ├── schema.ts           # Zod schema = labeling guide
│   ├── extract.ts          # structured output + validate/retry loop
│   ├── llm.ts              # provider picker, pricing, cost
│   ├── score.ts            # normalization + metrics
│   ├── eval.ts             # eval runner
│   └── cli.ts              # pnpm extract "<text>"
└── test/                   # offline tests with MockLanguageModelV4
```

## 🇧🇷 Resumo em português

**O que é:** um extrator que transforma e-mails e mensagens de suporte em português num JSON validado (categoria, prioridade, nome do cliente, número do pedido, sentimento, ação pedida e resumo). Usa o Vercel AI SDK 7 com saída estruturada e schema Zod. Quando o modelo devolve um JSON inválido, o erro de validação volta para ele e ele tenta de novo.

**Como rodar:** `pnpm install`, coloque a `DEEPSEEK_API_KEY` no ambiente e rode `pnpm extract "texto do ticket"` ou `pnpm eval` para avaliar nos 60 exemplos sintéticos rotulados. Os testes (`pnpm test`) rodam offline, com modelo mockado.

**O que demonstra:** engenharia de saída estruturada, avaliação com métricas reais (acurácia por campo, taxa de JSON inválido, custo por 1.000 tickets, latência) e a análise de trade-off do modo *thinking*: +5 pontos de acerto exato por cerca de 3× o custo. Próximo passo sugerido: a variante para NF-e e boleto com validação de dígito verificador.

## License

MIT © 2026 Victor Calazans
