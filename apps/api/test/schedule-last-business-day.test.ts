import assert from 'node:assert/strict';
import test from 'node:test';
import { ScheduleFrequency } from '@prisma/client';
import {
  LAST_BUSINESS_DAY,
  computeNextRunAt,
  lastBusinessDayOfMonth,
} from '../src/scheduled-tasks/schedule-utils';

test('último dia útil: mês que termina em dia de semana usa o último dia', () => {
  assert.equal(lastBusinessDayOfMonth(2026, 11), 31); // dez/2026 termina numa quinta
  assert.equal(lastBusinessDayOfMonth(2026, 5), 30); // jun/2026 termina numa terça
});

test('último dia útil: fim de semana recua para a sexta', () => {
  assert.equal(lastBusinessDayOfMonth(2027, 0), 29); // 31/01/2027 é domingo
  assert.equal(lastBusinessDayOfMonth(2027, 1), 26); // 28/02/2027 é domingo
  assert.equal(lastBusinessDayOfMonth(2026, 7), 31); // 31/08/2026 é segunda
  assert.equal(lastBusinessDayOfMonth(2026, 2), 31); // 31/03/2026 é terça
  assert.equal(lastBusinessDayOfMonth(2026, 9), 30); // 31/10/2026 é sábado -> sexta 30
});

test('computeNextRunAt mensal com último dia útil', () => {
  const run = (from: string) =>
    computeNextRunAt({
      frequency: ScheduleFrequency.monthly,
      timeOfDay: '09:00',
      dayOfMonth: LAST_BUSINESS_DAY,
      from: new Date(from),
    });
  assert.deepEqual(run('2026-12-14T10:00:00'), new Date('2026-12-31T09:00:00'));
  // passou do horário no último dia útil: vai para o do mês seguinte (jan/2027 -> sexta 29)
  assert.deepEqual(run('2026-12-31T09:30:00'), new Date('2027-01-29T09:00:00'));
  // antes do horário do próprio dia ainda dispara hoje
  assert.deepEqual(run('2027-01-29T08:00:00'), new Date('2027-01-29T09:00:00'));
  // fim de semana depois do último dia útil já cai no mês seguinte
  assert.deepEqual(run('2027-01-30T12:00:00'), new Date('2027-02-26T09:00:00'));
});

test('dia fixo continua igual (31 em mês curto vira o último dia do mês)', () => {
  const next = computeNextRunAt({
    frequency: ScheduleFrequency.monthly,
    timeOfDay: '09:00',
    dayOfMonth: 31,
    from: new Date('2027-02-10T10:00:00'),
  });
  assert.deepEqual(next, new Date('2027-02-28T09:00:00'));
});

test('dia do mês inválido continua recusado', () => {
  for (const dayOfMonth of [-1, 32, 1.5]) {
    assert.throws(() =>
      computeNextRunAt({ frequency: ScheduleFrequency.monthly, timeOfDay: '09:00', dayOfMonth, from: new Date('2026-12-01T00:00:00') }),
    );
  }
});
