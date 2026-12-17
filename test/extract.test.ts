import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it } from 'vitest';
import { extractTicket } from '../src/extract.js';

const valid = {
  category: 'delivery',
  priority: 'high',
  customer_name: 'Mariana Costa',
  order_id: '#48213',
  sentiment: 'negative',
  requested_action: 'status_update',
  summary: 'Pedido atrasado há uma semana.',
};

const reply = (text: string) => ({
  content: [{ type: 'text' as const, text }],
  finishReason: { unified: 'stop' as const, raw: undefined },
  usage: {
    inputTokens: { total: 1000, noCache: 1000, cacheRead: undefined, cacheWrite: undefined },
    outputTokens: { total: 100, text: 100, reasoning: undefined },
  },
  warnings: [],
});

/** Mock model that returns the given texts in order. */
function mockModel(...texts: string[]) {
  let call = 0;
  const model = new MockLanguageModelV4({ doGenerate: async () => reply(texts[Math.min(call++, texts.length - 1)]) });
  return model;
}

describe('extractTicket', () => {
  it('returns the validated ticket on the first try', async () => {
    const res = await extractTicket('texto', { model: mockModel(JSON.stringify(valid)) });
    expect(res).toMatchObject({ ok: true, attempts: 1, ticket: valid, inputTokens: 1000, outputTokens: 100 });
    // 1000 * 0.30/1M + 100 * 1.20/1M with the default DeepSeek prices
    expect(res.costUsd).toBeCloseTo(0.00042, 8);
  });

  it('retries with the validation error when the schema does not match', async () => {
    const bad = JSON.stringify({ ...valid, priority: 'super-urgent' });
    const model = mockModel(bad, JSON.stringify(valid));
    const res = await extractTicket('texto', { model });

    expect(res).toMatchObject({ ok: true, attempts: 2 });
    expect(res.costUsd).toBeCloseTo(0.00084, 8); // both attempts are billed
    const retryPrompt = JSON.stringify(model.doGenerateCalls[1].prompt);
    expect(retryPrompt).toContain('super-urgent'); // previous answer is sent back
    expect(retryPrompt).toContain('não passou na validação');
  });

  it('gives up after the retry budget and reports invalid output', async () => {
    const model = mockModel('{"category": "delivery"', 'not json at all');
    const res = await extractTicket('texto', { model, retries: 2 });

    expect(res.ok).toBe(false);
    expect(res.attempts).toBe(3);
    expect(model.doGenerateCalls).toHaveLength(3);
  });
});
