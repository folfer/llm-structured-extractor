import { generateText, NoObjectGeneratedError, Output, type LanguageModel, type LanguageModelUsage, type ModelMessage } from 'ai';
import { costUsd, providerOptions } from './llm.js';
import { Ticket } from './schema.js';

const INSTRUCTIONS =
  'Você faz a triagem de tickets de suporte de um e-commerce brasileiro. ' +
  'Extraia os campos seguindo exatamente as definições do schema. ' +
  'Não invente dados: use null quando a informação não estiver no texto.';

export type ExtractResult = { attempts: number; inputTokens: number; outputTokens: number; costUsd: number } & (
  | { ok: true; ticket: Ticket }
  | { ok: false; error: string }
);

/**
 * Structured output + Zod validation. If the model returns JSON that does not
 * parse or does not match the schema, we send the validation error back and ask
 * again, up to `retries` extra attempts. Network/API errors are not retried here.
 */
export async function extractTicket(
  text: string,
  { model, retries = 2 }: { model: LanguageModel; retries?: number },
): Promise<ExtractResult> {
  const messages: ModelMessage[] = [{ role: 'user', content: text }];
  const totals = { inputTokens: 0, outputTokens: 0, costUsd: 0 };
  const add = (u: LanguageModelUsage) => {
    totals.inputTokens += u.inputTokens ?? 0;
    totals.outputTokens += u.outputTokens ?? 0;
    totals.costUsd += costUsd(u);
  };

  for (let attempt = 1; ; attempt++) {
    try {
      const res = await generateText({
        model,
        instructions: INSTRUCTIONS,
        messages,
        output: Output.object({ schema: Ticket, name: 'ticket' }),
        providerOptions,
      });
      add(res.usage);
      return { ok: true, ticket: res.output, attempts: attempt, ...totals };
    } catch (err) {
      if (!NoObjectGeneratedError.isInstance(err)) throw err;
      if (err.usage) add(err.usage);
      const reason = String(err.cause ?? err.message).slice(0, 500);
      if (attempt > retries) return { ok: false, error: reason, attempts: attempt, ...totals };
      messages.push(
        { role: 'assistant', content: err.text ?? '' },
        { role: 'user', content: `Sua resposta não passou na validação: ${reason}\nResponda de novo apenas com o JSON válido.` },
      );
    }
  }
}
