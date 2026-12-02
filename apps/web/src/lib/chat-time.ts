// Horários do chat do João, como num aplicativo de mensagens: a hora pequena em cada balão e um separador
// ("Hoje", "Ontem", "28/11/2026") quando muda o dia. Sempre no fuso do navegador de quem lê.
// Puro (sem React), testado em apps/api/test/chat-time.test.ts.

function parse(iso: string): Date | null {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** "14:05" (vazio se a data não for válida). */
export function chatTime(iso: string): string {
  const date = parse(iso);
  return date ? `${pad(date.getHours())}:${pad(date.getMinutes())}` : '';
}

/** "02/12/2026 às 14:05" — para a dica (title) do horário. */
export function chatFullTime(iso: string): string {
  const date = parse(iso);
  return date ? `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} às ${chatTime(iso)}` : '';
}

/** Chave do dia civil local ("2026-12-02"), para saber onde entra o separador. */
export function chatDayKey(iso: string): string {
  const date = parse(iso);
  return date ? `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` : '';
}

/** "Hoje", "Ontem" ou "28/11/2026", em relação a `now`. */
export function chatDayLabel(iso: string, now: Date = new Date()): string {
  const date = parse(iso);
  if (!date) return '';
  const key = chatDayKey(iso);
  if (key === chatDayKey(now.toISOString())) return 'Hoje';
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12);
  if (key === chatDayKey(yesterday.toISOString())) return 'Ontem';
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
}

/** Em quais posições da lista entra o separador de dia: na 1ª mensagem e sempre que o dia muda. */
export function daySeparatorIndexes(messages: ReadonlyArray<{ createdAt: string }>): Set<number> {
  const result = new Set<number>();
  let previous = '';
  messages.forEach((message, index) => {
    const key = chatDayKey(message.createdAt);
    if (key && key !== previous) result.add(index);
    if (key) previous = key;
  });
  return result;
}
