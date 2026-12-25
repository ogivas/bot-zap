import type { KnowledgeKind } from '../types.ts';

export interface PlaybookItem {
  kind: KnowledgeKind;
  title: string;
  priceLabel: string;
  content: string;
}

export const COMPLETE_BOT_PLAYBOOK: PlaybookItem[] = [
  // =========================================================================
  // SERVIÇOS E PLANOS (6 cenários)
  // =========================================================================
  {
    kind: 'service',
    title: 'Diagnóstico Gratuito e Apresentação (30 min)',
    priceLabel: 'Gratuito',
    content:
      'Bate-papo online de 30 minutos pelo Google Meet, sem compromisso, para entender o cenário da sua empresa, mostrar exemplos práticos e indicar o caminho mais econômico e rápido.',
  },
  {
    kind: 'service',
    title: 'Plano Start — Presença e Atendimento Rápido',
    priceLabel: 'R$ 590/mês',
    content:
      'Porta de entrada para autônomos e negócios locais que querem parar de perder clientes no WhatsApp. Inclui atendimento imediato 24h, catálogo de serviços, respostas frequentes e captura de contatos.',
  },
  {
    kind: 'service',
    title: 'Plano Essencial — Gestão e Qualificação de Leads',
    priceLabel: 'R$ 890/mês',
    content:
      'Ideal para pequenas empresas em crescimento. Inclui atendimento 24h humanizado, roteiro comercial de qualificação de leads, envio de propostas e suporte em horário comercial.',
  },
  {
    kind: 'service',
    title: 'Plano Profissional — Automação Completa + Google Agenda',
    priceLabel: 'R$ 1.790/mês',
    content:
      'Nosso plano mais escolhido pelas empresas. Inclui tudo do Essencial mais agendamento automático no Google Agenda, painel de métricas, transbordo inteligente para vendedores e acompanhamento mensal de conversão.',
  },
  {
    kind: 'service',
    title: 'Plano Enterprise — Operação Sob Medida e Integrações',
    priceLabel: 'A partir de R$ 3.490/mês',
    content:
      'Para alto volume de atendimentos ou múltiplas filiais. Inclui integração personalizada com CRM/ERP, múltiplos atendentes simultâneos, relatórios executivos e gerente dedicado.',
  },
  {
    kind: 'service',
    title: 'Implantação Expressa (Setup Único)',
    priceLabel: 'R$ 490 (isento no anual)',
    content:
      'Configuração completa do número oficial, personalização dos scripts comerciais da empresa e treinamento prático da equipe em até 48 horas úteis. Gratuita para fechamentos no plano semestral ou anual.',
  },

  // =========================================================================
  // OBJEÇÕES DE VENDAS & CONVERSÃO (6 cenários)
  // =========================================================================
  {
    kind: 'faq',
    title: 'Objeção: "Tá caro / puxado / fora do orçamento"',
    priceLabel: '',
    content:
      'Mostre valor antes de desconto: o Plano Start custa menos de R$ 20 por dia — geralmente um único cliente recuperado já paga o mês inteiro. Ofereça 5% de desconto no Pix, parcelamento em até 12x, opção de começar pelo Start (R$ 590) ou fazer o Diagnóstico Gratuito para ver o retorno antes de investir.',
  },
  {
    kind: 'faq',
    title: 'Objeção: "Vou pensar / depois te falo / ver com meu sócio"',
    priceLabel: '',
    content:
      'Respeite o tempo do cliente sem pressionar de forma chata. Pergunte de forma leve qual ponto ficou em aberto (valor, prazo ou como funciona na prática) e sugira enviar um resumo curtinho para o sócio ou já deixar reservada uma conversa rápida gratuita de 20 minutos com ambos.',
  },
  {
    kind: 'faq',
    title: 'Objeção: "Já tenho alguém atendendo ou uso outro concorrente"',
    priceLabel: '',
    content:
      'Valorize o trabalho da equipe atual: nossa solução não substitui o time, ela elimina o tempo perdido com perguntas repetitivas e atende fora do horário comercial (noite, almoço e fins de semana), entregando o cliente pronto e aquecido para o vendedor fechar.',
  },
  {
    kind: 'faq',
    title: 'Objeção: "Não tenho tempo para configurar / não entendo de tecnologia"',
    priceLabel: '',
    content:
      'Tranquilize totalmente: nossa equipe faz 100% da configuração e entrega tudo funcionando pronto. O cliente só precisa aprovar os textos e começar a receber os agendamentos.',
  },
  {
    kind: 'faq',
    title: 'Descontos, plano anual e condições especiais',
    priceLabel: '',
    content:
      'No Pix à vista há 5% de desconto. No plano semestral oferecemos 10% de desconto + isenção do setup, e no plano anual são 20% de desconto + setup gratuito (economia equivalente a mais de 2 meses grátis).',
  },
  {
    kind: 'faq',
    title: 'Existe teste grátis ou demonstração prática?',
    priceLabel: '',
    content:
      'Fazemos uma demonstração ao vivo de 30 minutos (gratuita) mostrando o sistema funcionando no segmento exato do cliente, além da garantia incondicional de 7 dias após a ativação com reembolso total.',
  },

  // =========================================================================
  // PAGAMENTO, CONTRATO, PRAZOS E GARANTIA (6 cenários)
  // =========================================================================
  {
    kind: 'faq',
    title: 'Formas de pagamento, parcelamento e Nota Fiscal',
    priceLabel: '',
    content:
      'Aceitamos Pix (com 5% de desconto à vista), cartão de crédito em até 12x e boleto bancário para empresas (CNPJ). Emitimos Nota Fiscal Eletrônica (NF-e) em 100% das contratações.',
  },
  {
    kind: 'faq',
    title: 'Prazo de entrega, implantação e início das atividades',
    priceLabel: '',
    content:
      'O início acontece em até 24 horas úteis após a aprovação. A implantação completa com personalização comercial e testes leva de 3 a 7 dias úteis (ou até 48h na Implantação Expressa).',
  },
  {
    kind: 'faq',
    title: 'Fidelidade, cancelamento e garantia de reembolso',
    priceLabel: '',
    content:
      'Garantia total de 7 dias corridos com devolução de 100% do valor se não gostar. Nos planos mensais não existe multa de fidelidade: basta solicitar o cancelamento com 30 dias de antecedência.',
  },
  {
    kind: 'faq',
    title: 'Preciso ter CNPJ ou pode contratar como Pessoa Física (CPF)?',
    priceLabel: '',
    content:
      'Atendemos tanto empresas com CNPJ (MEI, ME, Ltda) quanto profissionais liberais e autônomos no CPF (médicos, advogados, corretores, consultores, esteticistas etc.).',
  },
  {
    kind: 'faq',
    title: 'Posso mudar de plano depois (upgrade ou downgrade)?',
    priceLabel: '',
    content:
      'Sim! Você pode começar no plano menor e subir de plano a qualquer momento conforme o volume de clientes crescer, pagando apenas a diferença proporcional sem burocracia.',
  },
  {
    kind: 'faq',
    title: 'Como funciona o contrato e a segurança jurídica?',
    priceLabel: '',
    content:
      'O contrato é digital com assinatura eletrônica válida em todo o Brasil, cláusulas simples e transparentes, detalhando escopo, prazos, sigilo e conformidade com a LGPD.',
  },

  // =========================================================================
  // OPERAÇÃO, AGENDA, SUPORTE E SEGURANÇA (7 cenários)
  // =========================================================================
  {
    kind: 'faq',
    title: 'Horário de atendimento comercial e suporte técnico',
    priceLabel: '',
    content:
      'O atendimento automático funciona 24 horas por dia, 7 dias por semana (inclusive feriados e madrugadas). A equipe humana fica disponível de segunda a sexta, das 09:00 às 18:00 (horário de Brasília).',
  },
  {
    kind: 'faq',
    title: 'Agendamento, confirmação e remarcação de reuniões',
    priceLabel: '',
    content:
      'Verificamos os horários livres em tempo real na nossa agenda aqui mesmo pelo WhatsApp. Após escolher o melhor horário, enviamos o convite no Google Agenda. Remarcações são gratuitas avisando com até 2 horas de antecedência.',
  },
  {
    kind: 'faq',
    title: 'Vocês atendem empresas de todo o Brasil ou só uma cidade?',
    priceLabel: '',
    content:
      'Atendemos 100% online clientes de todos os estados do Brasil — desde capitais até cidades do interior — com suporte próximo por WhatsApp e videochamada.',
  },
  {
    kind: 'faq',
    title: 'Segurança de dados, LGPD e bloqueio de WhatsApp',
    priceLabel: '',
    content:
      'Trabalhamos exclusivamente com a API oficial do WhatsApp Business (Meta Cloud API), o que garante máxima estabilidade, selo profissional e proteção contra bloqueios, seguindo 100% a LGPD.',
  },
  {
    kind: 'faq',
    title: 'Preciso trocar meu número atual de WhatsApp?',
    priceLabel: '',
    content:
      'Você pode usar seu número comercial atual ou ativar um número novo dedicado ao atendimento. Nossa equipe acompanha toda a migração passo a passo para você não perder contatos.',
  },
  {
    kind: 'faq',
    title: 'Como funciona quando o cliente quer falar com um humano?',
    priceLabel: '',
    content:
      'A qualquer momento, se o cliente pedir ou surgir um assunto específico/negociação especial, a conversa é transferida na hora para um especialista da equipe com todo o histórico organizado.',
  },
  {
    kind: 'faq',
    title: 'Suporte pós-venda e acompanhamento de resultados',
    priceLabel: '',
    content:
      'Após a entrega você não fica sozinho: fazemos acompanhamento contínuo, ajustes nas respostas para aumentar a taxa de fechamento e suporte direto pelo WhatsApp.',
  },
  // =========================================================================
  // RESOLUÇÃO AUTÔNOMA DE PROBLEMAS & FECHAMENTO DIRETO NO CHAT (4 cenários)
  // =========================================================================
  {
    kind: 'faq',
    title: 'Problema: Cliente não recebeu acesso, link, login ou senha',
    priceLabel: '',
    content:
      'Resolva no próprio chat primeiro: acolha com calma, peça o e-mail usado na compra, oriente checar a caixa de Spam/Lixo Eletrônico ou aba Promoções e testar redefinir a senha. Só encaminhe para humano se o cliente confirmar que já checou tudo e o acesso realmente não chegou.',
  },
  {
    kind: 'faq',
    title: 'Problema: Erro no pagamento, Pix não aprovado ou cartão recusado',
    priceLabel: '',
    content:
      'Resolva na hora sem perder a venda: oriente conferir o limite ou a notificação de aprovação no app do banco, ofereça finalizar no Pix com 5% de desconto na hora ou gerar outro link de cartão em até 12x. Só encaminhe para humano se houver cobrança duplicada que precise estorno manual.',
  },
  {
    kind: 'faq',
    title: 'Problema: Dificuldade de uso, erro no sistema ou reclamação',
    priceLabel: '',
    content:
      'Ouça sem ficar na defensiva, valide a frustração e pergunte exatamente qual erro ou travamento apareceu. Dê o passo prático imediato (atualizar a página, testar em aba anônima ou reconectar a conta) e confirme se normalizou. Só ofereça passar para um humano se o erro técnico continuar depois desse teste.',
  },
  {
    kind: 'faq',
    title: 'Fechamento ativo: Cliente quer contratar ou fechar agora',
    priceLabel: '',
    content:
      'Feche a venda direto no chat sem burocracia: confirme o plano ideal pro objetivo dele, reforce a garantia de 7 dias e pergunte se prefere pagar no Pix (com 5% de desconto) ou parcelar no cartão em até 12x, já pedindo o e-mail para liberar a ativação.',
  },
];

export const DEFAULT_QUALIFICATION_QUESTIONS: string[] = [
  'Qual é o seu nome?',
  'Qual o nome da sua empresa ou ramo de atuação?',
  'Qual o seu maior desafio hoje no atendimento ou nas vendas?',
  'Qual plano ou solução mais chamou sua atenção?',
  'Qual o seu melhor e-mail para enviarmos o convite da reunião ou proposta?',
  'Para quando você pretende colocar isso rodando?',
];
