// Ganho parcial de execução com erro (src/executions/partial-gain.ts).
// Regras puras + banco descartável (hub_dev na porta 5544, mesma trava dos outros testes com banco).
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, before } from 'node:test';
import { gainedExecutionWhere, partialGainOnError, reportedUnits } from '../src/executions/partial-gain';
import { limparTmp } from './_limpar-tmp';

test('reportedUnits: só o que o robô informou na chave da métrica', () => {
  assert.equal(reportedUnits({ notas_adicionadas: 32 }, 'notas_adicionadas'), 32);
  assert.equal(reportedUnits({ notas_adicionadas: 2.6 }, 'notas_adicionadas'), 3);
  assert.equal(reportedUnits({ notas_adicionadas: -4 }, 'notas_adicionadas'), 0);
  assert.equal(reportedUnits({ outra: 5 }, 'notas_adicionadas'), null);
  assert.equal(reportedUnits(undefined, 'notas_adicionadas'), null);
  assert.equal(reportedUnits({ x: Number.NaN }, 'x'), null);
});

test('partialGainOnError: credita só itens informados e > 0 (sem métrica, erro continua sem ganho)', () => {
  assert.deepEqual(partialGainOnError(32, 120), { unitsProcessed: 32, manualEstimatedSeconds: 3840 });
  assert.equal(partialGainOnError(null, 120), null);
  assert.equal(partialGainOnError(0, 120), null);
  // robô sem tempo configurado: guarda os itens, ganho 0 (e o relatório não o conta)
  assert.deepEqual(partialGainOnError(5, 0), { unitsProcessed: 5, manualEstimatedSeconds: 0 });
});

/* eslint-disable @typescript-eslint/no-explicit-any */
const url = process.env.TEST_DATABASE_URL ?? '';
const skip = !/\/hub_dev(\?|$)/.test(url) || !/:5544\//.test(url)
  ? 'defina TEST_DATABASE_URL apontando para o banco descartável (hub_dev na porta 5544)'
  : false;

const tmp = mkdtempSync(join(tmpdir(), 'partial-gain-'));
const cwdOriginal = process.cwd();
let prisma: any;
let reports: any;
let executions: any;
let admin: any;
const ROBOT = 'pg-robot';
const ago = (min: number) => new Date(Date.now() - min * 60_000);

async function wipe() {
  await prisma.execution.deleteMany({ where: { id: { startsWith: 'pg-ex' } } });
  await prisma.robot.deleteMany({ where: { id: ROBOT } });
  await prisma.user.deleteMany({ where: { id: 'pg-user' } });
}

before(async () => {
  if (skip) return;
  process.chdir(tmp);
  process.env.DATABASE_URL = url;
  const { PrismaService } = await import('../src/prisma/prisma.service');
  const { ReportsService } = await import('../src/reports/reports.service');
  const { ExecutionsService } = await import('../src/executions/executions.service');
  prisma = new PrismaService();
  await prisma.$connect();
  reports = new ReportsService(prisma);
  executions = new ExecutionsService(prisma);
  await wipe();
  admin = await prisma.user.create({ data: { id: 'pg-user', name: 'Admin PG', email: 'pg-user@example.invalid', passwordHash: 'x', role: 'admin', departments: [] } });
  await prisma.robot.create({ data: { id: ROBOT, slug: ROBOT, name: 'PG Notas', command: 'echo', manualSecondsPerUnit: 120, unitMetricKey: 'notas_adicionadas', unitLabel: 'nota' } });
  const running = (id: string, min: number) =>
    prisma.execution.create({ data: { id, robotId: ROBOT, userId: 'pg-user', status: 'running', createdAt: ago(min), startedAt: ago(min) } });
  // sucesso com 2 notas (240 s)
  await running('pg-ex1', 50);
  await executions.markAsSuccess('pg-ex1', 'ok', undefined, { unitsProcessed: 2 });
  // erro depois de adicionar 3 notas (360 s)
  await running('pg-ex2', 40);
  await executions.markAsError('pg-ex2', '1 de 4 notas não foi adicionada', partialGainOnError(3, 120));
  // erro sem métrica: continua sem ganho
  await running('pg-ex3', 30);
  await executions.markAsError('pg-ex3', 'login falhou', partialGainOnError(null, 120));
  // erro com a métrica em 0
  await running('pg-ex4', 20);
  await executions.markAsError('pg-ex4', 'nenhuma nota', partialGainOnError(0, 120));
});

after(async () => {
  if (prisma) {
    await wipe();
    await prisma.$disconnect();
  }
  process.chdir(cwdOriginal);
  limparTmp(tmp);
});

test('markAsError grava itens e ganho só quando há ganho parcial', { skip }, async () => {
  const rows = await prisma.execution.findMany({ where: { id: { startsWith: 'pg-ex' } }, orderBy: { id: 'asc' }, select: { id: true, status: true, unitsProcessed: true, manualEstimatedSeconds: true, errorMessage: true } });
  assert.deepEqual(rows.map((r: any) => [r.id, r.status, r.unitsProcessed, r.manualEstimatedSeconds]), [
    ['pg-ex1', 'success', 2, 240],
    ['pg-ex2', 'error', 3, 360],
    ['pg-ex3', 'error', null, null],
    ['pg-ex4', 'error', null, null],
  ]);
  assert.equal(rows[1].errorMessage, '1 de 4 notas não foi adicionada');
});

test('gainedExecutionWhere: sucessos + erros com ganho gravado', { skip }, async () => {
  const ids = await prisma.execution.findMany({ where: { AND: [{ robotId: ROBOT }, gainedExecutionWhere()] }, orderBy: { id: 'asc' }, select: { id: true } });
  assert.deepEqual(ids.map((r: any) => r.id), ['pg-ex1', 'pg-ex2']);
});

test('relatório Tempo ganho conta as notas feitas na execução com erro', { skip }, async () => {
  const report = await reports.getTimeSavingsReport(admin, { robotId: ROBOT });
  assert.equal(report.totals.savedSeconds, 600);
  assert.equal(report.totals.executions, 2);
});
