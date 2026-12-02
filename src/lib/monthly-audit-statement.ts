import { OWNER_EXPENSE_CATEGORIES } from '../types/expenses';

export interface MonthlyStatementTripInput {
  tipo?: string | null;
  income?: number | null;
  cajaComunMonto?: number | null;
  motivo?: string | null;
  notaEspecial?: string | null;
}

export interface MonthlyStatementExpenseInput {
  description?: string | null;
  amount?: number | null;
}

export interface MonthlyStatementRecordInput {
  id: string;
  date: string;
  vtCode?: string | null;
  km?: string | null;
  production?: number | null;
  totalGastos?: number | null;
  tickets?: number | null;
  cajaComun?: number | null;
  sobrante?: number | null;
  entregaAyudante?: number | null;
  entregaCompania?: number | null;
  trips?: MonthlyStatementTripInput[];
  expenses?: MonthlyStatementExpenseInput[];
}

export interface MonthlyStatementOwnerExpenseInput {
  id: string;
  busId?: string | null;
  expenseDate: string;
  category: string;
  description: string;
  provider?: string | null;
  totalAmount?: number | null;
  paidAmount?: number | null;
  pendingBalance?: number | null;
  paymentMethod?: string | null;
  comprobanteRef?: string | null;
  status?: string | null;
  origenPago?: string | null;
  descontadoEnRuta?: boolean | null;
}

export interface OwnerExpenseDetailItem {
  id: string;
  date: string;
  description: string;
  provider?: string;
  comprobanteRef?: string;
  paymentMethod: string;
  totalAmount: number;
  paidAmount: number;
  pendingBalance: number;
}

export interface OwnerExpenseCategoryAudit {
  id: string;
  name: string;
  icon: string;
  count: number;
  totalAmount: number;
  paidAmount: number;
  pendingBalance: number;
  detalles: OwnerExpenseDetailItem[];
}

export type ControlAlertTag =
  | 'OK'
  | 'SIN CAJA'
  | 'KM = 0'
  | 'KM ATÍPICO'
  | 'FREC = 0'
  | 'GASTO ALTO'
  | 'SIN ENT. CÍA';

export interface ControlAnomalyItem {
  fecha: string;
  tipo: 'SIN_CAJA' | 'KM_CERO' | 'KM_ATIPICO' | 'FREC_CERO' | 'GASTO_ALTO' | 'SIN_ENT_CIA';
  etiqueta: ControlAlertTag;
  detalle: string;
}

export interface DailyTimelineRow {
  fecha: string;
  tieneRegistro: boolean;
  vtCodes: string[];
  frecRealizadas: number;
  frecProgramadas: number;
  frecNoRealizadas: number;
  frecIngresoEspecial: number;
  produccionBruta: number;
  gastosCarretera: number;
  dieselDia: number;
  tickets: number;
  egresosRuta: number;
  entregaCompania: number;
  entregaAyudante: number;
  totalEntregado: number;
  kmRecorridos: number;
  ingresoPorKm: number;
  pctEgresos: number;
  alertas: ControlAlertTag[];
  estadoAlerta: string;
  mensajeAuditor?: string;
}

export interface MonthlyAuditStatementPayload {
  busId: string;
  monthStr: string;
  monthFormatted: string;
  startDate: string;
  endDate: string;
  auditoriaOperativa: {
    diasEsperados: number;
    diasRegistrados: number;
    diasFaltantes: number;
    registrosEncontrados: number;
    missingDates: string[];
    asistenciaPct: number;
    frecuenciasProgramadas: number;
    frecuenciasRealizadas: number;
    frecuenciasNoRealizadas: number;
    ingresosEspeciales: number;
    cumplimientoPct: number;
    kilometrosRecorridos: number;
    ingresoPorKm: number;
    dieselPorKm: number;
    kmPorDolarDiesel: number;
    ingresoPorFrecuencia: number;
    ingresoPorDiaLaborado: number;
  };
  estadoResultados: {
    ingresosBrutos: number;
    efectivoRuta: number;
    cajaComun: number;
    sobrante: number;
    gastosDiesel: number;
    pctDiesel: number;
    otrosGastosCarretera: number;
    totalGastosCarretera: number;
    totalTickets: number;
    totalEgresosRuta: number;
    pctEgresosSobreIngreso: number;
    saldoLiquidarRuta: number;
    entregaEfectivoAyudante: number;
    entregaCompania: number;
    totalEntregado: number;
    gastosDirectosSocio: number;
    utilidadNetaFinal: number;
    utilidadNetaBolsillo: number;
    margenUtilidadFinalPct: number;
  };
  conciliacion: {
    ingresosBrutos: number;
    egresosRuta: number;
    saldoCalculadoRuta: number;
    entregaAyudante: number;
    entregaCompania: number;
    totalEntregado: number;
    delta: number;
    cuadra: boolean;
    estado: 'CUADRE_EXACTO' | 'SOBRANTE' | 'FALTANTE';
    flujoSocio: {
      recibidoEnManoAyudante: number;
      retenidoCompania: number;
      descontadoGastosDirectos: number;
      pagadoGastosDirectos: number;
      deudaPendienteTalleres: number;
      saldoNetoEnManoTrasGastos: number;
      saldoNetoFinalConsolidado: number;
    };
  };
  gastosSocio: {
    categories: OwnerExpenseCategoryAudit[];
    totalGastosSocio: number;
    totalPagadoEfectivoTransf: number;
    totalDeudasTalleresPendientes: number;
    cantidadMovimientos: number;
  };
  anexoDiario: DailyTimelineRow[];
  totalesAnexo: {
    frecRealizadas: number;
    produccionBruta: number;
    egresosRuta: number;
    entregaCompania: number;
    entregaAyudante: number;
    totalEntregado: number;
    kmRecorridos: number;
  };
  anomaliasControl: {
    diasFaltantes: string[];
    kmCeroDias: Array<{ fecha: string; produccionBruta: number }>;
    kmAtipicosDias: Array<{
      fecha: string;
      kmRecorridos: number;
      promedioKm: number;
      tipoDesviacion: 'BAJO' | 'ALTO';
    }>;
    frecCeroDias: Array<{
      fecha: string;
      produccionBruta: number;
      kmRecorridos: number;
    }>;
    promedioKmDiario: number;
    rendimientoKmPorDolarDiesel: number;
    gastoAltoDias: Array<{
      fecha: string;
      produccionBruta: number;
      egresosRuta: number;
      pctEgresos: number;
    }>;
    sinEntregaCompaniaDias: Array<{
      fecha: string;
      produccionBruta: number;
      cajaComun: number;
    }>;
    totalAlertas: number;
    resumenAlertas: ControlAnomalyItem[];
  };
}

export function roundCurrency2(value: number): number {
  const rounded = Math.round((Number(value) || 0) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export const REPORT_BUILD_VERSION = 'v3.61.86';

export function formatReportGeneratedTimestamp(date: Date = new Date()): string {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

const USD_DECIMAL_FORMATTER = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatUSD(val: number, opts?: { signed?: boolean }): string {
  const num = Number(val);
  const safeNum = Number.isFinite(num) ? num : 0;
  const rounded = roundCurrency2(safeNum);
  const absFormatted = USD_DECIMAL_FORMATTER.format(Math.abs(rounded)).replace(/[^0-9.,]/g, '');
  if (rounded < 0) return `-$${absFormatted}`;
  if (opts?.signed && rounded > 0) return `+$${absFormatted}`;
  return `$${absFormatted}`;
}

export function formatMonthNameES(ym: string): string {
  if (!ym || !ym.includes('-')) return ym || '';
  const [y, m] = ym.split('-');
  const months = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
  ];
  const idx = parseInt(m, 10) - 1;
  return `${months[idx] || m} ${y}`;
}

export function isDieselExpenseDescription(description?: string | null): boolean {
  const desc = (description || '').toLowerCase();
  return (
    desc.includes('diesel') ||
    desc.includes('diésel') ||
    desc.includes('combustible') ||
    desc.includes('gasolina')
  );
}

export function isDirectOwnerExpense(
  expense: MonthlyStatementOwnerExpenseInput,
  options?: { allowBus01DemoSamples?: boolean }
): boolean {
  if (!expense) return false;
  if (expense.status === 'ANULADO') return false;
  if (
    expense.id?.startsWith('demo-exp-') &&
    options?.allowBus01DemoSamples === false
  ) {
    return false;
  }

  const descLower = (expense.description || '').toLowerCase();
  const isRouteDeducted =
    expense.origenPago === 'AYUDANTE_RUTA' ||
    expense.descontadoEnRuta === true ||
    expense.comprobanteRef?.includes('AYUDANTE_RUTA') ||
    expense.description?.includes('[RUTA-AYUDANTE]') ||
    (expense.paymentMethod === 'EFECTIVO' &&
      (descLower.includes('ayudante') ||
        descLower.includes('chofer') ||
        descLower.includes('liquidado') ||
        descLower.includes('ruta')));

  return !isRouteDeducted;
}

export function enumerateDatesInRange(startDate: string, endDate: string): string[] {
  if (!startDate || !endDate) return [];
  const res: string[] = [];
  const curr = new Date(`${startDate}T12:00:00`);
  const last = new Date(`${endDate}T12:00:00`);
  if (Number.isNaN(curr.getTime()) || Number.isNaN(last.getTime())) return [];
  while (curr <= last) {
    const y = curr.getFullYear();
    const m = String(curr.getMonth() + 1).padStart(2, '0');
    const d = String(curr.getDate()).padStart(2, '0');
    res.push(`${y}-${m}-${d}`);
    curr.setDate(curr.getDate() + 1);
  }
  return res;
}

export interface BuildMonthlyAuditStatementInput {
  busId: string;
  monthStr: string;
  startDate: string;
  endDate: string;
  records: MonthlyStatementRecordInput[];
  vtFrecCounts?: Record<string, number>;
  ownerExpenses?: MonthlyStatementOwnerExpenseInput[];
  allowBus01DemoSamples?: boolean;
}

export function buildMonthlyAuditStatement(
  input: BuildMonthlyAuditStatementInput
): MonthlyAuditStatementPayload {
  const records = input.records || [];
  const vtFrecCounts = input.vtFrecCounts || {};
  const allDates = enumerateDatesInRange(input.startDate, input.endDate);
  const diasEsperados = allDates.length > 0 ? allDates.length : 1;

  const byDate = new Map<string, MonthlyStatementRecordInput[]>();
  for (const r of records) {
    const list = byDate.get(r.date) || [];
    list.push(r);
    byDate.set(r.date, list);
  }

  let totalProduction = 0;
  let totalCajaComun = 0;
  let totalSobrante = 0;
  let totalGastos = 0;
  let totalTickets = 0;
  let totalEntregaAyudante = 0;
  let totalEntregaCompania = 0;
  let totalKm = 0;
  let totalDiesel = 0;

  let totalFrecProgramadas = 0;
  let totalFrecRealizadas = 0;
  let totalFrecNoRealizadas = 0;
  let totalFrecEspeciales = 0;

  const missingDates: string[] = [];
  const anexoDiario: DailyTimelineRow[] = [];
  const dayCajaComunMap = new Map<string, number>();

  const datesToIterate = allDates.length > 0 ? allDates : Array.from(byDate.keys()).sort();

  for (const date of datesToIterate) {
    const recs = byDate.get(date) || [];
    if (recs.length === 0) {
      missingDates.push(date);
      anexoDiario.push({
        fecha: date,
        tieneRegistro: false,
        vtCodes: [],
        frecRealizadas: 0,
        frecProgramadas: 0,
        frecNoRealizadas: 0,
        frecIngresoEspecial: 0,
        produccionBruta: 0,
        gastosCarretera: 0,
        dieselDia: 0,
        tickets: 0,
        egresosRuta: 0,
        entregaCompania: 0,
        entregaAyudante: 0,
        totalEntregado: 0,
        kmRecorridos: 0,
        ingresoPorKm: 0,
        pctEgresos: 0,
        alertas: ['SIN CAJA'],
        estadoAlerta: 'SIN CAJA',
        mensajeAuditor: 'SIN REGISTRO DE CAJA / PENDIENTE DE AUDITORÍA',
      });
      continue;
    }

    const dayProd = roundCurrency2(recs.reduce((s, r) => s + (Number(r.production) || 0), 0));
    const dayCC = roundCurrency2(recs.reduce((s, r) => s + (Number(r.cajaComun) || 0), 0));
    const daySob = roundCurrency2(recs.reduce((s, r) => s + (Number(r.sobrante) || 0), 0));
    const dayGastos = roundCurrency2(recs.reduce((s, r) => s + (Number(r.totalGastos) || 0), 0));
    const dayTickets = roundCurrency2(recs.reduce((s, r) => s + (Number(r.tickets) || 0), 0));
    const dayEgresos = roundCurrency2(dayGastos + dayTickets);
    const dayEntAyu = roundCurrency2(recs.reduce((s, r) => s + (Number(r.entregaAyudante) || 0), 0));
    const dayEntCia = roundCurrency2(recs.reduce((s, r) => s + (Number(r.entregaCompania) || 0), 0));
    const dayTotalEnt = roundCurrency2(dayEntCia + dayEntAyu);
    const dayKm = roundCurrency2(recs.reduce((s, r) => s + (parseFloat(r.km || '0') || 0), 0));

    const tripsAll = recs.flatMap((r) => r.trips || []);
    const dayFrecReal = tripsAll.filter(
      (t) => t.tipo === 'frecuencia' || (!t.tipo && (Number(t.income) || 0) > 0)
    ).length;
    const dayFrecNoReal = tripsAll.filter((t) => t.tipo === 'no_realizada').length;
    const dayFrecEsp = tripsAll.filter((t) => t.tipo === 'ingreso_especial').length;
    const frecConTipo = tripsAll.filter((t) => t.tipo && t.tipo !== 'frecuencia').length;
    const vtFallback = recs.reduce((s, r) => s + (vtFrecCounts[r.vtCode || ''] || 0), 0);
    const dayFrecProg =
      frecConTipo > 0
        ? dayFrecReal + dayFrecNoReal + dayFrecEsp
        : vtFallback > 0
          ? vtFallback
          : dayFrecReal;

    const dayExpenses = recs.flatMap((r) => r.expenses || []);
    const dayDiesel = roundCurrency2(
      dayExpenses
        .filter((e) => isDieselExpenseDescription(e.description))
        .reduce((s, e) => s + (Number(e.amount) || 0), 0)
    );

    totalProduction = roundCurrency2(totalProduction + dayProd);
    totalCajaComun = roundCurrency2(totalCajaComun + dayCC);
    totalSobrante = roundCurrency2(totalSobrante + daySob);
    totalGastos = roundCurrency2(totalGastos + dayGastos);
    totalTickets = roundCurrency2(totalTickets + dayTickets);
    totalEntregaAyudante = roundCurrency2(totalEntregaAyudante + dayEntAyu);
    totalEntregaCompania = roundCurrency2(totalEntregaCompania + dayEntCia);
    totalKm = roundCurrency2(totalKm + dayKm);
    totalDiesel = roundCurrency2(totalDiesel + dayDiesel);

    totalFrecProgramadas += dayFrecProg;
    totalFrecRealizadas += dayFrecReal;
    totalFrecNoRealizadas += dayFrecNoReal;
    totalFrecEspeciales += dayFrecEsp;

    dayCajaComunMap.set(date, dayCC);
    anexoDiario.push({
      fecha: date,
      tieneRegistro: true,
      vtCodes: recs.map((r) => r.vtCode).filter((v): v is string => !!v),
      frecRealizadas: dayFrecReal,
      frecProgramadas: dayFrecProg,
      frecNoRealizadas: dayFrecNoReal,
      frecIngresoEspecial: dayFrecEsp,
      produccionBruta: dayProd,
      gastosCarretera: dayGastos,
      dieselDia: dayDiesel,
      tickets: dayTickets,
      egresosRuta: dayEgresos,
      entregaCompania: dayEntCia,
      entregaAyudante: dayEntAyu,
      totalEntregado: dayTotalEnt,
      kmRecorridos: dayKm,
      ingresoPorKm: dayKm > 0 ? dayProd / dayKm : 0,
      pctEgresos: dayProd > 0 ? (dayEgresos / dayProd) * 100 : 0,
      alertas: ['OK'],
      estadoAlerta: 'OK',
    });
  }

  const diasRegistrados = byDate.size;
  const registrosEncontrados = records.length;
  const diasFaltantes = missingDates.length;

  const efectivoRuta = roundCurrency2(totalProduction - totalCajaComun - totalSobrante);
  const totalEgresosRuta = roundCurrency2(totalGastos + totalTickets);
  const otrosGastosCarretera = roundCurrency2(Math.max(0, totalGastos - totalDiesel));
  const totalEntregado = roundCurrency2(totalEntregaAyudante + totalEntregaCompania);
  const saldoLiquidarRuta = roundCurrency2(totalProduction - totalEgresosRuta);
  const cuadreDelta = roundCurrency2(totalEntregado - saldoLiquidarRuta);
  const cuadra = Math.abs(cuadreDelta) < 0.01;

  const pctDiesel = totalProduction > 0 ? (totalDiesel / totalProduction) * 100 : 0;
  const pctEgresosSobreIngreso = totalProduction > 0 ? (totalEgresosRuta / totalProduction) * 100 : 0;
  const cumplimientoPct =
    totalFrecProgramadas > 0 ? (totalFrecRealizadas / totalFrecProgramadas) * 100 : 0;
  const ingresoPorKm = totalKm > 0 ? totalProduction / totalKm : 0;
  const dieselPorKm = totalKm > 0 ? totalDiesel / totalKm : 0;
  const kmPorDolarDiesel = totalDiesel > 0 ? totalKm / totalDiesel : 0;

  // Detección automática de anomalías operativas y financieras por día
  const diasConKmPositivo = anexoDiario.filter((r) => r.tieneRegistro && r.kmRecorridos > 0);
  const promedioKmDiario =
    diasConKmPositivo.length > 0 ? totalKm / diasConKmPositivo.length : 0;

  const kmCeroDias: Array<{ fecha: string; produccionBruta: number }> = [];
  const kmAtipicosDias: Array<{
    fecha: string;
    kmRecorridos: number;
    promedioKm: number;
    tipoDesviacion: 'BAJO' | 'ALTO';
  }> = [];
  const frecCeroDias: Array<{
    fecha: string;
    produccionBruta: number;
    kmRecorridos: number;
  }> = [];
  const gastoAltoDias: Array<{
    fecha: string;
    produccionBruta: number;
    egresosRuta: number;
    pctEgresos: number;
  }> = [];
  const sinEntregaCompaniaDias: Array<{
    fecha: string;
    produccionBruta: number;
    cajaComun: number;
  }> = [];
  const resumenAlertas: ControlAnomalyItem[] = [];

  for (const row of anexoDiario) {
    if (!row.tieneRegistro) {
      resumenAlertas.push({
        fecha: row.fecha,
        tipo: 'SIN_CAJA',
        etiqueta: 'SIN CAJA',
        detalle: 'Sin registro de caja / pendiente de auditoría',
      });
      continue;
    }

    const tags: ControlAlertTag[] = [];

    if (row.produccionBruta > 0 && row.kmRecorridos <= 0) {
      tags.push('KM = 0');
      kmCeroDias.push({ fecha: row.fecha, produccionBruta: row.produccionBruta });
      resumenAlertas.push({
        fecha: row.fecha,
        tipo: 'KM_CERO',
        etiqueta: 'KM = 0',
        detalle: `Producción ${formatUSD(row.produccionBruta)} con odómetro en 0 km`,
      });
    } else if (
      row.kmRecorridos > 0 &&
      diasConKmPositivo.length >= 3 &&
      promedioKmDiario > 0 &&
      (row.kmRecorridos < promedioKmDiario * 0.55 ||
        row.kmRecorridos > promedioKmDiario * 1.65)
    ) {
      const tipoDesviacion = row.kmRecorridos < promedioKmDiario * 0.55 ? 'BAJO' : 'ALTO';
      tags.push('KM ATÍPICO');
      kmAtipicosDias.push({
        fecha: row.fecha,
        kmRecorridos: row.kmRecorridos,
        promedioKm: Math.round(promedioKmDiario),
        tipoDesviacion,
      });
      resumenAlertas.push({
        fecha: row.fecha,
        tipo: 'KM_ATIPICO',
        etiqueta: 'KM ATÍPICO',
        detalle: `${Math.round(row.kmRecorridos)} km (${tipoDesviacion} vs prom. ${Math.round(promedioKmDiario)} km/día)`,
      });
    }

    if (row.produccionBruta > 0 && row.frecRealizadas === 0) {
      tags.push('FREC = 0');
      frecCeroDias.push({
        fecha: row.fecha,
        produccionBruta: row.produccionBruta,
        kmRecorridos: row.kmRecorridos,
      });
      resumenAlertas.push({
        fecha: row.fecha,
        tipo: 'FREC_CERO',
        etiqueta: 'FREC = 0',
        detalle: `Producción ${formatUSD(row.produccionBruta)} y ${Math.round(row.kmRecorridos)} km con 0 frecuencias registradas`,
      });
    }

    if (row.produccionBruta > 0 && row.pctEgresos > 70) {
      tags.push('GASTO ALTO');
      gastoAltoDias.push({
        fecha: row.fecha,
        produccionBruta: row.produccionBruta,
        egresosRuta: row.egresosRuta,
        pctEgresos: row.pctEgresos,
      });
      resumenAlertas.push({
        fecha: row.fecha,
        tipo: 'GASTO_ALTO',
        etiqueta: 'GASTO ALTO',
        detalle: `Egresos ${formatUSD(row.egresosRuta)} (${row.pctEgresos.toFixed(1)}% de prod. ${formatUSD(row.produccionBruta)})`,
      });
    }

    if (row.produccionBruta > 0 && row.entregaCompania <= 0) {
      const dayCC = dayCajaComunMap.get(row.fecha) || 0;
      tags.push('SIN ENT. CÍA');
      sinEntregaCompaniaDias.push({
        fecha: row.fecha,
        produccionBruta: row.produccionBruta,
        cajaComun: dayCC,
      });
      resumenAlertas.push({
        fecha: row.fecha,
        tipo: 'SIN_ENT_CIA',
        etiqueta: 'SIN ENT. CÍA',
        detalle: `Entrega Compañía $0.00 (Prod: ${formatUSD(row.produccionBruta)}, CC: ${formatUSD(dayCC)})`,
      });
    }

    row.alertas = tags.length > 0 ? tags : ['OK'];
    row.estadoAlerta = row.alertas.join(' / ');
  }

  const ingresoPorFrecuencia = totalFrecRealizadas > 0 ? totalProduction / totalFrecRealizadas : 0;
  const ingresoPorDiaLaborado = diasRegistrados > 0 ? totalProduction / diasRegistrados : 0;
  const asistenciaPct = diasEsperados > 0 ? (diasRegistrados / diasEsperados) * 100 : 0;

  const expensesInMonth = (input.ownerExpenses || []).filter((e) => {
    const matchMonth = typeof e.expenseDate === 'string' && e.expenseDate.startsWith(input.monthStr);
    return matchMonth && isDirectOwnerExpense(e, { allowBus01DemoSamples: input.allowBus01DemoSamples });
  });

  const categories: OwnerExpenseCategoryAudit[] = OWNER_EXPENSE_CATEGORIES.map((meta) => {
    const items = expensesInMonth
      .filter((e) => e.category === meta.id)
      .sort((a, b) => a.expenseDate.localeCompare(b.expenseDate));

    const totalAmount = roundCurrency2(items.reduce((s, e) => s + (Number(e.totalAmount) || 0), 0));
    const paidAmount = roundCurrency2(items.reduce((s, e) => s + (Number(e.paidAmount) || 0), 0));
    const pendingBalance = roundCurrency2(items.reduce((s, e) => s + (Number(e.pendingBalance) || 0), 0));

    return {
      id: meta.id,
      name: meta.name,
      icon: meta.icon,
      count: items.length,
      totalAmount,
      paidAmount,
      pendingBalance,
      detalles: items.map((e) => ({
        id: e.id,
        date: e.expenseDate,
        description: e.description,
        provider: e.provider || undefined,
        comprobanteRef: e.comprobanteRef || undefined,
        paymentMethod: e.paymentMethod || 'EFECTIVO',
        totalAmount: roundCurrency2(Number(e.totalAmount) || 0),
        paidAmount: roundCurrency2(Number(e.paidAmount) || 0),
        pendingBalance: roundCurrency2(Number(e.pendingBalance) || 0),
      })),
    };
  });

  const totalGastosSocio = roundCurrency2(categories.reduce((s, c) => s + c.totalAmount, 0));
  const totalPagadoEfectivoTransf = roundCurrency2(categories.reduce((s, c) => s + c.paidAmount, 0));
  const totalDeudasTalleresPendientes = roundCurrency2(categories.reduce((s, c) => s + c.pendingBalance, 0));
  const cantidadMovimientos = categories.reduce((s, c) => s + c.count, 0);

  const utilidadNetaFinal = roundCurrency2(totalEntregado - totalGastosSocio);
  const utilidadNetaBolsillo = roundCurrency2(totalEntregaAyudante - totalGastosSocio);
  const margenUtilidadFinalPct = totalProduction > 0 ? (utilidadNetaFinal / totalProduction) * 100 : 0;

  return {
    busId: input.busId,
    monthStr: input.monthStr,
    monthFormatted: formatMonthNameES(input.monthStr),
    startDate: input.startDate,
    endDate: input.endDate,
    auditoriaOperativa: {
      diasEsperados,
      diasRegistrados,
      diasFaltantes,
      registrosEncontrados,
      missingDates,
      asistenciaPct,
      frecuenciasProgramadas: totalFrecProgramadas,
      frecuenciasRealizadas: totalFrecRealizadas,
      frecuenciasNoRealizadas: totalFrecNoRealizadas,
      ingresosEspeciales: totalFrecEspeciales,
      cumplimientoPct,
      kilometrosRecorridos: totalKm,
      ingresoPorKm,
      dieselPorKm,
      kmPorDolarDiesel,
      ingresoPorFrecuencia,
      ingresoPorDiaLaborado,
    },
    estadoResultados: {
      ingresosBrutos: totalProduction,
      efectivoRuta,
      cajaComun: totalCajaComun,
      sobrante: totalSobrante,
      gastosDiesel: totalDiesel,
      pctDiesel,
      otrosGastosCarretera,
      totalGastosCarretera: totalGastos,
      totalTickets,
      totalEgresosRuta,
      pctEgresosSobreIngreso,
      saldoLiquidarRuta,
      entregaEfectivoAyudante: totalEntregaAyudante,
      entregaCompania: totalEntregaCompania,
      totalEntregado,
      gastosDirectosSocio: totalGastosSocio,
      utilidadNetaFinal,
      utilidadNetaBolsillo,
      margenUtilidadFinalPct,
    },
    conciliacion: {
      ingresosBrutos: totalProduction,
      egresosRuta: totalEgresosRuta,
      saldoCalculadoRuta: saldoLiquidarRuta,
      entregaAyudante: totalEntregaAyudante,
      entregaCompania: totalEntregaCompania,
      totalEntregado,
      delta: cuadreDelta,
      cuadra,
      estado: cuadra ? 'CUADRE_EXACTO' : cuadreDelta > 0 ? 'SOBRANTE' : 'FALTANTE',
      flujoSocio: {
        recibidoEnManoAyudante: totalEntregaAyudante,
        retenidoCompania: totalEntregaCompania,
        descontadoGastosDirectos: totalGastosSocio,
        pagadoGastosDirectos: totalPagadoEfectivoTransf,
        deudaPendienteTalleres: totalDeudasTalleresPendientes,
        saldoNetoEnManoTrasGastos: utilidadNetaBolsillo,
        saldoNetoFinalConsolidado: utilidadNetaFinal,
      },
    },
    gastosSocio: {
      categories,
      totalGastosSocio,
      totalPagadoEfectivoTransf,
      totalDeudasTalleresPendientes,
      cantidadMovimientos,
    },
    anexoDiario,
    totalesAnexo: {
      frecRealizadas: totalFrecRealizadas,
      produccionBruta: totalProduction,
      egresosRuta: totalEgresosRuta,
      entregaCompania: totalEntregaCompania,
      entregaAyudante: totalEntregaAyudante,
      totalEntregado,
      kmRecorridos: totalKm,
    },
    anomaliasControl: {
      diasFaltantes: missingDates,
      kmCeroDias,
      kmAtipicosDias,
      frecCeroDias,
      promedioKmDiario: Math.round(promedioKmDiario),
      rendimientoKmPorDolarDiesel: kmPorDolarDiesel,
      gastoAltoDias,
      sinEntregaCompaniaDias,
      totalAlertas: resumenAlertas.length,
      resumenAlertas,
    },
  };
}
