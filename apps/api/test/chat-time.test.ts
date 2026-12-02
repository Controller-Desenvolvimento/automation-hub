import assert from 'node:assert/strict';
import test from 'node:test';
// Código do frontend (puro, sem React) testado aqui junto com os testes do hub, que é onde roda `tsx --test`.
import { chatDayKey, chatDayLabel, chatFullTime, chatTime, daySeparatorIndexes } from '../../web/src/lib/chat-time';

// Datas no fuso local (o mesmo que o navegador usa), para o teste valer em qualquer máquina.
const at = (y: number, m: number, d: number, h: number, min: number) => new Date(y, m - 1, d, h, min, 30).toISOString();
const NOW = new Date(2026, 11, 2, 15, 0); // 02/12/2026 15:00

test('hora curta no balão e completa na dica, sempre com dois dígitos', () => {
  assert.equal(chatTime(at(2026, 12, 2, 9, 5)), '09:05');
  assert.equal(chatTime(at(2026, 12, 2, 23, 59)), '23:59');
  assert.equal(chatFullTime(at(2026, 12, 2, 9, 5)), '02/12/2026 às 09:05');
});

test('data inválida não quebra a tela: fica sem horário', () => {
  for (const bad of ['', 'ontem', 'not-a-date']) {
    assert.equal(chatTime(bad), '');
    assert.equal(chatFullTime(bad), '');
    assert.equal(chatDayKey(bad), '');
    assert.equal(chatDayLabel(bad, NOW), '');
  }
});

test('separador do dia: Hoje, Ontem ou a data', () => {
  assert.equal(chatDayLabel(at(2026, 12, 2, 0, 1), NOW), 'Hoje');
  assert.equal(chatDayLabel(at(2026, 12, 1, 23, 50), NOW), 'Ontem');
  assert.equal(chatDayLabel(at(2026, 11, 28, 10, 0), NOW), '28/11/2026');
  // Virada de mês e de ano.
  assert.equal(chatDayLabel(at(2026, 11, 30, 18, 0), new Date(2026, 11, 1, 8, 0)), 'Ontem');
  assert.equal(chatDayLabel(at(2026, 12, 31, 22, 0), new Date(2027, 0, 1, 8, 0)), 'Ontem');
});

test('o separador entra na 1ª mensagem e quando o dia muda (conversa que atravessa a meia-noite)', () => {
  const messages = [
    { createdAt: at(2026, 12, 1, 23, 50) }, // pergunta às 23:50
    { createdAt: at(2026, 12, 1, 23, 51) }, // resposta às 23:51
    { createdAt: at(2026, 12, 2, 0, 5) }, // nova pergunta depois da meia-noite
    { createdAt: at(2026, 12, 2, 0, 6) },
  ];
  assert.deepEqual([...daySeparatorIndexes(messages)], [0, 2]);
  assert.deepEqual([...daySeparatorIndexes([])], []);
  // Mensagem com data ruim não cria separador nem atrapalha o seguinte.
  assert.deepEqual([...daySeparatorIndexes([{ createdAt: at(2026, 12, 2, 8, 0) }, { createdAt: 'x' }, { createdAt: at(2026, 12, 2, 9, 0) }])], [0]);
});
