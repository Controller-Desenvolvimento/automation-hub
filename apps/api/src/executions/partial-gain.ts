import { ExecutionStatus, Prisma } from '@prisma/client';

// Ganho parcial de uma execução que terminou com ERRO.
//
// Robôs como o SpedGov e a selagem terminam com erro quando alguma nota falha, mas as notas que
// deram certo foram feitas de verdade. Se o robô INFORMOU a métrica de itens dele (AH_METRIC com a
// chave `unitMetricKey`, ou `itens_processados`) com um valor > 0, a execução com erro guarda esses
// itens e o ganho correspondente, e o relatório "Tempo ganho" passa a contá-la.
//
// Sem a métrica, nada muda: uma execução com erro continua sem ganho (no sucesso, a falta da métrica
// conta 1 item; no erro, isso creditaria trabalho que não foi feito). Vale só daqui para frente:
// execuções com erro antigas têm `manualEstimatedSeconds` nulo e continuam fora.

export type PartialGain = { unitsProcessed: number; manualEstimatedSeconds: number };

/** Itens informados pelo robô na métrica de unidades, ou null se ele não informou. */
export function reportedUnits(metrics: Record<string, number> | undefined, metricKey: string): number | null {
  const raw = metrics?.[metricKey];
  return typeof raw === 'number' && Number.isFinite(raw) ? Math.max(0, Math.round(raw)) : null;
}

/** O que gravar numa execução com erro, ou null quando não há ganho a creditar. */
export function partialGainOnError(units: number | null, manualSecondsPerUnit: number): PartialGain | null {
  if (units === null || units <= 0) return null;
  return { unitsProcessed: units, manualEstimatedSeconds: Math.max(0, manualSecondsPerUnit || 0) * units };
}

/** Execuções que entram no ganho de tempo: sucessos + erros com ganho parcial gravado. */
export function gainedExecutionWhere(): Prisma.ExecutionWhereInput {
  return {
    OR: [
      { status: ExecutionStatus.success },
      { status: ExecutionStatus.error, manualEstimatedSeconds: { gt: 0 } },
    ],
  };
}
