import { z } from 'zod';

// The labeling rules live in the schema descriptions: the model reads them,
// and they are the same rules used to label data/tickets.jsonl.
export const Ticket = z.object({
  category: z
    .enum(['delivery', 'billing', 'product', 'account', 'cancellation', 'other'])
    .describe(
      'Assunto do problema. delivery: atraso, extravio, avaria ou violação no transporte, endereço de entrega, prazo. ' +
        'billing: cobrança, pagamento (PIX, boleto, cartão), reembolso, nota fiscal. ' +
        'product: defeito, item errado, troca por tamanho/cor, dúvidas sobre produto ou devolução. ' +
        'account: login, senha, dados cadastrais, LGPD, segurança da conta. ' +
        'cancellation: quer cancelar pedido ou assinatura por desistência/engano (sem outro problema). ' +
        'other: elogios, sugestões e o que não se encaixa acima.',
    ),
  priority: z
    .enum(['low', 'medium', 'high', 'urgent'])
    .describe(
      'urgent: ameaça legal/reputacional (Procon, Reclame Aqui, processo, contestação no banco), risco à segurança física, ou cobrança duplicada/não reconhecida. ' +
        'high: algo quebrado ou bloqueado agora (pedido muito atrasado/extraviado, produto com defeito/errado/danificado, sem acesso à conta, dinheiro retido). ' +
        'medium: pedidos de rotina (troca por preferência, cancelar antes do envio, alterar dados, status dentro do prazo, nota fiscal). ' +
        'low: dúvidas, elogios e sugestões, sem problema a resolver.',
    ),
  customer_name: z
    .string()
    .nullable()
    .describe('Nome do cliente (quem comprou), como escrito no texto, sem pronomes de tratamento. null se não aparecer.'),
  order_id: z
    .string()
    .nullable()
    .describe('Número do pedido exatamente como aparece (ex.: "#48213", "PED-2026-00417"). Protocolos e códigos de rastreio não são pedido. null se não houver.'),
  sentiment: z.enum(['negative', 'neutral', 'positive']).describe('Tom predominante do cliente.'),
  requested_action: z
    .enum(['refund', 'replacement', 'cancel', 'status_update', 'update_data', 'restore_access', 'information', 'none'])
    .describe(
      'O que o cliente quer que a empresa faça. refund: dinheiro de volta/estorno. replacement: troca, reenvio, conserto ou assistência técnica. ' +
        'cancel: cancelar pedido ainda não enviado ou assinatura. status_update: saber status/prazo de pedido, pagamento ou reembolso. ' +
        'update_data: alterar ou excluir dados (endereço, e-mail, telefone, NF, LGPD, e-mails de marketing). restore_access: recuperar login/senha. ' +
        'information: dúvida ou envio de documento (nota fiscal, 2ª via de boleto). none: nenhuma ação (elogio, sugestão).',
    ),
  summary: z.string().min(1).max(240).describe('Resumo do ticket em uma frase, em português.'),
});

export type Ticket = z.infer<typeof Ticket>;

/** Fields with a single correct answer; `summary` is free text and is not scored. */
export const SCORED_FIELDS = ['category', 'priority', 'customer_name', 'order_id', 'sentiment', 'requested_action'] as const;
export type ScoredField = (typeof SCORED_FIELDS)[number];

export const Label = Ticket.omit({ summary: true });
export type Label = z.infer<typeof Label>;
