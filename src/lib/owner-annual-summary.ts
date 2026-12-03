import {
  formatUSD,
  isDirectOwnerExpense,
  MonthlyStatementOwnerExpenseInput,
  roundCurrency2,
} from './monthly-audit-statement';

export interface AnnualRouteRecordInput {
  date: string;
  production?: number | null;
  totalGastos?: number | null;
  tickets?: number | null;
  entregaAyudante?: number | null;
  entregaCompania?: number | null;
}

export interface AnnualAuditMonthRow {
  monthNumber: number;
  monthName: string;
  produccionRuta: number;
  egresosRuta: number;
  entregadoRuta: number;
  gastosSocio: number;
  utilidadNeta: number;
  margenPct: number;
  hasActivity: boolean;
}

export interface AnnualAuditSummaryPayload {
  busId: string;
  year: number;
  months: AnnualAuditMonthRow[];
  totalProduccionRuta: number;
  totalEgresosRuta: number;
  totalEntregadoRuta: number;
  totalGastosSocio: number;
  totalUtilidadNeta: number;
  margenPromedioPct: number;
  promedioUtilidadMensual: number;
  bestMonth: string;
  highestExpenseMonth: string;
  categoryTotals: Record<string, number>;
  activeMonthsCount: number;
}

export interface BuildAnnualAuditSummaryInput {
  year: number;
  busId: string;
  records: AnnualRouteRecordInput[];
  ownerExpenses: MonthlyStatementOwnerExpenseInput[];
  allowBus01DemoSamples?: boolean;
}

export const ANNUAL_MONTH_NAMES_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
] as const;

export function normalizeAnnualBusNumber(busId?: string | null): string {
  if (!busId || busId === 'TODOS') return '';
  const digits = String(busId).replace(/^BUS-/i, '').replace(/\D/g, '');
  return digits ? digits.padStart(2, '0') : '';
}

function isExpenseForBus(
  expenseBusId: string | null | undefined,
  targetBusId: string
): boolean {
  if (!targetBusId || targetBusId === 'TODOS') return true;
  if (!expenseBusId) return true;
  const targetClean = normalizeAnnualBusNumber(targetBusId);
  const expClean = normalizeAnnualBusNumber(expenseBusId);
  if (targetClean && expClean) {
    return targetClean === expClean;
  }
  return expenseBusId.toUpperCase() === targetBusId.toUpperCase();
}

function isLegacyDemoSampleId(id?: string | null): boolean {
  if (!id) return false;
  return id.startsWith('EXP-AUG-') || id.startsWith('EXP-SEP-') || id.startsWith('demo-exp-');
}

export function buildAnnualAuditSummary(
  input: BuildAnnualAuditSummaryInput
): AnnualAuditSummaryPayload {
  const {
    year,
    busId,
    records,
    ownerExpenses,
    allowBus01DemoSamples = false,
  } = input;

  const yearPrefix = `${year}-`;

  const validSocioExpenses = (ownerExpenses || []).filter((expense) => {
    if (!expense || typeof expense.expenseDate !== 'string') return false;
    if (!expense.expenseDate.startsWith(yearPrefix)) return false;
    if (!isExpenseForBus(expense.busId, busId)) return false;
    if (!allowBus01DemoSamples && isLegacyDemoSampleId(expense.id)) return false;
    return isDirectOwnerExpense(expense, { allowBus01DemoSamples });
  });

  const months: AnnualAuditMonthRow[] = [];
  let totalProduccionRuta = 0;
  let totalEgresosRuta = 0;
  let totalEntregadoRuta = 0;
  let totalGastosSocio = 0;
  let totalUtilidadNeta = 0;
  let activeMonthsCount = 0;
  const categoryTotals: Record<string, number> = {};

  for (let m = 1; m <= 12; m++) {
    const ym = `${year}-${String(m).padStart(2, '0')}`;

    const monthRecords = (records || []).filter(
      (r) => typeof r.date === 'string' && r.date.startsWith(ym)
    );

    const produccionRuta = roundCurrency2(
      monthRecords.reduce((sum, r) => sum + (Number(r.production) || 0), 0)
    );
    const egresosRuta = roundCurrency2(
      monthRecords.reduce(
        (sum, r) => sum + (Number(r.totalGastos) || 0) + (Number(r.tickets) || 0),
        0
      )
    );
    const entregadoRuta = roundCurrency2(
      monthRecords.reduce(
        (sum, r) => sum + (Number(r.entregaAyudante) || 0) + (Number(r.entregaCompania) || 0),
        0
      )
    );

    const monthExpenses = validSocioExpenses.filter((e) =>
      e.expenseDate.startsWith(ym)
    );
    const gastosSocio = roundCurrency2(
      monthExpenses.reduce((sum, e) => sum + (Number(e.totalAmount) || 0), 0)
    );

    monthExpenses.forEach((e) => {
      const cat = e.category || 'OTROS';
      categoryTotals[cat] = roundCurrency2(
        (categoryTotals[cat] || 0) + (Number(e.totalAmount) || 0)
      );
    });

    const utilidadNeta = roundCurrency2(entregadoRuta - gastosSocio);
    const margenPct =
      produccionRuta > 0 ? roundCurrency2((utilidadNeta / produccionRuta) * 100) : 0;
    const hasActivity =
      monthRecords.length > 0 ||
      produccionRuta > 0 ||
      egresosRuta > 0 ||
      entregadoRuta > 0 ||
      gastosSocio > 0;

    if (hasActivity) {
      activeMonthsCount++;
      totalProduccionRuta = roundCurrency2(totalProduccionRuta + produccionRuta);
      totalEgresosRuta = roundCurrency2(totalEgresosRuta + egresosRuta);
      totalEntregadoRuta = roundCurrency2(totalEntregadoRuta + entregadoRuta);
      totalGastosSocio = roundCurrency2(totalGastosSocio + gastosSocio);
      totalUtilidadNeta = roundCurrency2(totalUtilidadNeta + utilidadNeta);
    }

    months.push({
      monthNumber: m,
      monthName: ANNUAL_MONTH_NAMES_ES[m - 1],
      produccionRuta,
      egresosRuta,
      entregadoRuta,
      gastosSocio,
      utilidadNeta,
      margenPct,
      hasActivity,
    });
  }

  const promedioUtilidadMensual =
    activeMonthsCount > 0
      ? roundCurrency2(totalUtilidadNeta / activeMonthsCount)
      : 0;
  const margenPromedioPct =
    totalProduccionRuta > 0
      ? roundCurrency2((totalUtilidadNeta / totalProduccionRuta) * 100)
      : 0;

  const activeMonths = months.filter((m) => m.hasActivity);
  let bestMonth = '';
  let highestExpenseMonth = '';

  if (activeMonths.length > 0) {
    const best = [...activeMonths].sort((a, b) => b.utilidadNeta - a.utilidadNeta)[0];
    bestMonth = `${best.monthName} (${formatUSD(best.utilidadNeta)})`;

    const highestExp = [...activeMonths].sort((a, b) => b.gastosSocio - a.gastosSocio)[0];
    highestExpenseMonth = `${highestExp.monthName} (${formatUSD(highestExp.gastosSocio)})`;
  }

  return {
    busId,
    year,
    months,
    totalProduccionRuta,
    totalEgresosRuta,
    totalEntregadoRuta,
    totalGastosSocio,
    totalUtilidadNeta,
    margenPromedioPct,
    promedioUtilidadMensual,
    bestMonth,
    highestExpenseMonth,
    categoryTotals,
    activeMonthsCount,
  };
}
