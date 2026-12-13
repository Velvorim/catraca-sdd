// Gateway de pagamento simulado (modo padrão). Resposta pelo final do cartão.
// GATEWAY_DELAY_SCALE multiplica os atrasos (1 = valores do brief; os testes usam 0.01).
// Respostas rápidas sorteiam em 2–4,5 s: dentro da faixa de 2–5 s do brief, com folga para o
// critério "confirmado em até 5 s" (tempo de rede e de banco somam ao atraso).
const FAST = [2, 4.5];
const RULES = {
  '0001': ['approved', ...FAST],
  '0002': ['declined', ...FAST],
  '0003': ['approved', 30, 40],
  '0004': ['declined', 30, 40],
};
const FALLBACK = ['declined', ...FAST];

export function plan(cardNumber) {
  const [result, min, max] = RULES[String(cardNumber).slice(-4)] ?? FALLBACK;
  const scale = Number(process.env.GATEWAY_DELAY_SCALE ?? 1);
  return { result, delayMs: (min + Math.random() * (max - min)) * 1000 * scale };
}

export function charge(cardNumber) {
  const { result, delayMs } = plan(cardNumber);
  return new Promise((resolve) => setTimeout(resolve, delayMs, result));
}
