import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { DAILY_RECORD_LIST_SELECT } from '@/lib/canonical-record-payload';
import { buildMonthlyAuditStatement, isDieselExpenseDescription, roundCurrency2 } from '@/lib/monthly-audit-statement';
import { buildAnnualAuditSummary, normalizeAnnualBusNumber } from '@/lib/owner-annual-summary';

export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const type = url.searchParams.get('type') || 'diario';
    const date = url.searchParams.get('date') || '';
    const from = url.searchParams.get('from') || '';
    const to = url.searchParams.get('to') || '';
    const month = url.searchParams.get('month') || '';
    const conductorId = url.searchParams.get('conductorId') || '';
    const socioId = url.searchParams.get('socioId') || '';
    const busId = url.searchParams.get('busId') || '';

    // ─── CAJA COMÚN REPORT ───
    if (type === 'caja-comun') {
      return handleCajaComunReport(from, to, socioId, busId);
    }

    // ─── ANNUAL REPORT (SSOT v3.61.89) ───
    if (type === 'annual') {
      const yearParam = url.searchParams.get('year') || String(new Date().getFullYear());
      return handleAnnualReport(yearParam, socioId, busId);
    }

    // Build date range
    let startDate = from;
    let endDate = to;

    if (type === 'diario' && date) {
      startDate = date;
      endDate = date;
    } else if (type === 'semanal' && !from) {
      // Default: week of reference date or today (Mon-Sun)
      const baseDate = date ? new Date(date + 'T12:00:00') : new Date();
      const dayOfWeek = baseDate.getDay();
      const diffToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
      const monday = new Date(baseDate);
      monday.setDate(baseDate.getDate() - diffToMonday);
      const sunday = new Date(monday);
      sunday.setDate(monday.getDate() + 6);
      startDate = monday.toISOString().split('T')[0];
      endDate = sunday.toISOString().split('T')[0];
    } else if (type === 'mensual' || type === 'conductor' || type === 'monthly' || type === 'estado-resultados') {
      const yearParam = url.searchParams.get('year');
      let yStr = '';
      let mStr = '';
      if (month && month.includes('-')) {
        [yStr, mStr] = month.split('-');
      } else if (yearParam && month) {
        yStr = String(yearParam);
        mStr = String(month).padStart(2, '0');
      } else {
        const now = new Date();
        yStr = String(now.getFullYear());
        mStr = String(now.getMonth() + 1).padStart(2, '0');
      }
      const daysInMonth = new Date(parseInt(yStr), parseInt(mStr), 0).getDate();
      startDate = `${yStr}-${mStr}-01`;
      endDate = `${yStr}-${mStr}-${String(daysInMonth).padStart(2, '0')}`;
    }

    const where: Record<string, unknown> = {};
    if (startDate && endDate) {
      where.date = { gte: startDate, lte: endDate };
    }
    if (conductorId) {
      where.ayudanteNombre = conductorId;
    }

    // Aislamiento Multi-Tenant por Socio Propietario o Unidad Física
    let effectiveSocioId = socioId;
    const cleanBusNum = busId && busId !== 'TODOS'
      ? busId.replace(/^BUS-/i, '').replace(/\D/g, '').padStart(2, '0')
      : '';

    if ((!effectiveSocioId || effectiveSocioId === 'TODOS') && busId && busId !== 'TODOS') {
      try {
        const busFound = await db.bus.findFirst({
          where: {
            OR: [
              { id: busId },
              { numeroDisco: cleanBusNum },
              { numeroDisco: busId },
            ],
          },
          select: { socioId: true },
        });
        if (busFound?.socioId) {
          effectiveSocioId = busFound.socioId;
        }
      } catch {
        /* ignore */
      }
    }

    const orFilters: Array<Record<string, unknown>> = [];

    if (cleanBusNum) {
      const busConductorTags = [
        `BUS-${cleanBusNum}`,
        `Bus ${cleanBusNum}`,
        cleanBusNum,
        String(parseInt(cleanBusNum, 10)),
      ];
      orFilters.push({ conductor: { in: busConductorTags } });
      orFilters.push({ conductor: { startsWith: `BUS-${cleanBusNum}` } });
    }

    // Solo incluir filtro por nombres de tripulación del socio si NO se está consultando otra unidad distinta a la 01
    if (effectiveSocioId && effectiveSocioId !== 'TODOS' && (!cleanBusNum || cleanBusNum === '01')) {
      const socioPersonas = await db.persona.findMany({
        where: { socioId: effectiveSocioId },
        select: { nombre: true },
      });
      const crewNames = socioPersonas.map((p) => p.nombre).filter(Boolean);
      if (crewNames.length > 0) {
        orFilters.push({
          AND: [
            { OR: [{ ayudanteNombre: { in: crewNames } }, { conductor: { in: crewNames } }] },
            { NOT: { conductor: { startsWith: 'BUS-' } } },
          ],
        });
      }
    }

    if (orFilters.length > 0) {
      where.OR = orFilters;
    } else if (
      (effectiveSocioId && effectiveSocioId !== 'TODOS') ||
      (busId && busId !== 'TODOS' && cleanBusNum !== '01')
    ) {
      where.id = 'NO_RECORDS_YET';
    }

    // Fetch records with trips and expenses (sin photoUrl Base64 a nivel SQL)
    const records = await db.dailyRecord.findMany({
      where,
      orderBy: { date: 'asc' },
      select: {
        ...DAILY_RECORD_LIST_SELECT,
        trips: { orderBy: { order: 'asc' } },
        expenses: { orderBy: { order: 'asc' } },
      },
    });

    // Group by date
    const byDate = new Map<string, typeof records>();
    records.forEach(r => {
      const list = byDate.get(r.date) || [];
      list.push(r);
      byDate.set(r.date, list);
    });

    // ─── OPERATIONAL DATA: frecuencias programadas por VT ───
    const uniqueVtCodes = [...new Set(records.map(r => r.vtCode).filter((v): v is string => !!v))];
    const vtFrecCounts: Record<string, number> = {};
    if (uniqueVtCodes.length > 0) {
      // 1. Intentar desde tabla Frecuencia (1 sola consulta agrupada en lugar de N consultas por VT)
      const frecGroups = await db.frecuencia.groupBy({
        by: ['vtCode'],
        where: { vtCode: { in: uniqueVtCodes }, activo: true },
        _count: { id: true },
      });
      frecGroups.forEach(g => { vtFrecCounts[g.vtCode] = g._count.id; });

      // 2. Fallback: para VTs con count=0, leer del JSON de BusVT.frecuencias
      const vtsWithoutFrec = uniqueVtCodes.filter(vt => (vtFrecCounts[vt] || 0) === 0);
      if (vtsWithoutFrec.length > 0) {
        const busesVT = await db.busVT.findMany({
          where: { codigo: { in: vtsWithoutFrec } },
        });
        busesVT.forEach(bus => {
          const arr = Array.isArray(bus.frecuencias) ? bus.frecuencias : [];
          if (arr.length > 0) {
            vtFrecCounts[bus.codigo] = arr.length;
          }
        });
      }
    }

    // Calculate days in period
    let daysInPeriod = 1;
    if (startDate && endDate) {
      const d1 = new Date(startDate);
      const d2 = new Date(endDate);
      daysInPeriod = Math.round((d2.getTime() - d1.getTime()) / (1000 * 60 * 60 * 24)) + 1;
    }

    // Compute daily summaries
    const dailySummaries = Array.from(byDate.entries()).map(([date, recs]) => {
      const totalProduction = recs.reduce((s, r) => s + r.production, 0);
      const totalGastos = recs.reduce((s, r) => s + r.totalGastos, 0);
      const totalKm = recs.reduce((s, r) => s + (parseFloat(r.km || '0') || 0), 0);
      const totalEntregaCompania = recs.reduce((s, r) => s + r.entregaCompania, 0);
      const totalEntregaAyudante = recs.reduce((s, r) => s + r.entregaAyudante, 0);
      const totalTickets = recs.reduce((s, r) => s + r.tickets, 0);
      const totalCajaComun = recs.reduce((s, r) => s + r.cajaComun, 0);
      const totalSobrante = recs.reduce((s, r) => s + (r.sobrante || 0), 0);
      // Operational: frecuencias por tipo (usando campo tipo de Trip)
      const tripsAll = recs.flatMap(r => r.trips);
      const frecRealizadas = tripsAll.filter(t => t.tipo === 'frecuencia' || (!t.tipo && t.income > 0)).length;
      const frecNoRealizadas = tripsAll.filter(t => t.tipo === 'no_realizada').length;
      const frecIngresoEspecial = tripsAll.filter(t => t.tipo === 'ingreso_especial').length;
      // Frecuencias programadas = realizadas + no realizadas + ingresos especiales (lo que realmente se registró ese día)
      // Fallback: si no hay datos con tipo, usar conteo de tabla Frecuencia por VT
      const frecConTipo = tripsAll.filter(t => t.tipo && t.tipo !== 'frecuencia').length;
      const vtFallback = recs.reduce((s, r) => s + (vtFrecCounts[r.vtCode || ''] || 0), 0);
      const frecProgramadas = frecConTipo > 0
        ? frecRealizadas + frecNoRealizadas + frecIngresoEspecial
        : (vtFallback > 0 ? vtFallback : frecRealizadas);
      const dayExpenses = recs.flatMap(r => r.expenses || []);
      const dayDieselGasto = dayExpenses
        .filter(e => isDieselExpenseDescription(e.description))
        .reduce((s, e) => s + (e.amount || 0), 0);
      const dayPctDiesel = totalProduction > 0 ? (dayDieselGasto / totalProduction) * 100 : 0;
      const dayIngresoPorKm = totalKm > 0 ? totalProduction / totalKm : 0;
      const dayTotalEntregado = totalEntregaCompania + totalEntregaAyudante;
      const daySaldoALiquidar = totalProduction - totalGastos - totalTickets;
      const dayCuadreDelta = dayTotalEntregado - daySaldoALiquidar;
      const dayCuadra = Math.abs(dayCuadreDelta) < 0.01;

      return {
        date,
        records: recs,
        count: recs.length,
        totalProduction,
        totalGastos,
        totalKm,
        totalEntregaCompania,
        totalEntregaAyudante,
        totalTickets,
        totalCajaComun,
        totalSobrante,
        efectivoRuta: roundCurrency2(totalProduction - totalCajaComun - totalSobrante),
        totalEgresosRuta: roundCurrency2(totalGastos + totalTickets),
        dieselGasto: dayDieselGasto,
        pctDiesel: dayPctDiesel,
        ingresoPorKm: dayIngresoPorKm,
        dieselPorKm: totalKm > 0 ? dayDieselGasto / totalKm : 0,
        totalEntregado: dayTotalEntregado,
        saldoALiquidar: daySaldoALiquidar,
        cuadreDelta: dayCuadreDelta,
        cuadra: dayCuadra,
        frecProgramadas,
        frecRealizadas,
        frecNoRealizadas,
        frecIngresoEspecial,
      };
    });

    // Get unique ayudantes for filter
    const allAyudantes = await db.dailyRecord.findMany({
      select: { ayudanteNombre: true },
      distinct: ['ayudanteNombre'],
      where: { ayudanteNombre: { not: null } },
    });

    const conductorNames = allAyudantes.map(c => c.ayudanteNombre).filter(Boolean);

    // Aggregate operational totals
    const totalFrecProgramadas = dailySummaries.reduce((s, d) => s + d.frecProgramadas, 0);
    const totalFrecRealizadas = dailySummaries.reduce((s, d) => s + d.frecRealizadas, 0);
    const daysWorked = dailySummaries.length;
    const totalProduction = records.reduce((s, r) => s + r.production, 0);
    const totalGastos = records.reduce((s, r) => s + r.totalGastos, 0);
    const totalKm = records.reduce((s, r) => s + (parseFloat(r.km || "0") || 0), 0);
    const totalEntregaCompania = records.reduce((s, r) => s + r.entregaCompania, 0);
    const totalEntregaAyudante = records.reduce((s, r) => s + r.entregaAyudante, 0);
    const totalTickets = records.reduce((s, r) => s + r.tickets, 0);
    const totalEntregado = totalEntregaCompania + totalEntregaAyudante;
    const saldoALiquidar = totalProduction - totalGastos - totalTickets;
    const cuadreDelta = totalEntregado - saldoALiquidar;
    const cuadra = Math.abs(cuadreDelta) < 0.01;

    // Gasto de Diésel / Combustible
    const allExpenses = records.flatMap(r => r.expenses || []);
    const dieselGasto = allExpenses
      .filter(e => isDieselExpenseDescription(e.description))
      .reduce((s, e) => s + (e.amount || 0), 0);
    const pctDiesel = totalProduction > 0 ? (dieselGasto / totalProduction) * 100 : 0;
    const ingresoPorKm = totalKm > 0 ? totalProduction / totalKm : 0;
    const dieselPorKm = totalKm > 0 ? dieselGasto / totalKm : 0;

    // Motivos de pérdida (no realizadas)
    const allTrips = records.flatMap(r => r.trips);
    const motivosMap: Record<string, number> = {};
    allTrips.filter(t => t.tipo === 'no_realizada' && t.motivo).forEach(t => {
      const mKey = t.motivo as string;
      motivosMap[mKey] = (motivosMap[mKey] || 0) + 1;
    });
    const motivosPerdida = Object.entries(motivosMap).map(([motivo, count]) => ({ motivo, count })).sort((a, b) => b.count - a.count);

    // Auditoría de registros esperados vs encontrados
    const expectedRecords = daysInPeriod;
    const foundRecords = records.length;
    // Identificar fechas faltantes dentro del periodo seleccionado
    const missingDates: string[] = [];
    if (startDate && endDate && expectedRecords <= 62) {
      const recordedDateSet = new Set(records.map(r => r.date));
      const curr = new Date(startDate + "T12:00:00");
      const last = new Date(endDate + "T12:00:00");
      while (curr <= last) {
        const y = curr.getFullYear();
        const m = String(curr.getMonth() + 1).padStart(2, "0");
        const d = String(curr.getDate()).padStart(2, "0");
        const dateKey = `${y}-${m}-${d}`;
        if (!recordedDateSet.has(dateKey)) {
          missingDates.push(dateKey);
        }
        curr.setDate(curr.getDate() + 1);
      }
    }

    const totalCajaComun = records.reduce((s, r) => s + r.cajaComun, 0);
    const totalSobrante = records.reduce((s, r) => s + (r.sobrante || 0), 0);
    const totalFrecNoRealizadas = dailySummaries.reduce((s, d) => s + d.frecNoRealizadas, 0);
    const totalFrecIngresoEspecial = dailySummaries.reduce((s, d) => s + d.frecIngresoEspecial, 0);
    const totalEgresosRuta = roundCurrency2(totalGastos + totalTickets);
    const efectivoRuta = roundCurrency2(totalProduction - totalCajaComun - totalSobrante);
    const otrosGastosCarretera = roundCurrency2(Math.max(0, totalGastos - dieselGasto));

    let ownerExpensesRows: Array<{
      id: string;
      busId: string;
      expenseDate: string;
      category: string;
      description: string;
      provider: string | null;
      totalAmount: number;
      paidAmount: number;
      pendingBalance: number;
      paymentMethod: string;
      comprobanteRef: string | null;
      status: string;
    }> = [];

    if (startDate && endDate) {
      const expenseWhere: Record<string, unknown> = {
        expenseDate: { gte: startDate, lte: endDate },
        status: { not: 'ANULADO' },
      };
      if (cleanBusNum) {
        expenseWhere.busId = {
          in: [`BUS-${cleanBusNum}`, `Bus ${cleanBusNum}`, cleanBusNum, busId].filter(Boolean),
        };
      } else if (effectiveSocioId && effectiveSocioId !== 'TODOS') {
        const allowedVariants = await resolveSocioAllowedBusVariants(effectiveSocioId);
        if (allowedVariants.length > 0) {
          expenseWhere.busId = { in: allowedVariants };
        } else {
          expenseWhere.id = 'NO_EXPENSES_YET';
        }
      }
      ownerExpensesRows = await db.ownerExpense.findMany({
        where: expenseWhere,
        orderBy: { expenseDate: 'asc' },
        select: {
          id: true,
          busId: true,
          expenseDate: true,
          category: true,
          description: true,
          provider: true,
          totalAmount: true,
          paidAmount: true,
          pendingBalance: true,
          paymentMethod: true,
          comprobanteRef: true,
          status: true,
        },
      });
    }

    const monthStrForStatement =
      month && month.includes('-')
        ? month
        : startDate
          ? startDate.slice(0, 7)
          : new Date().toISOString().slice(0, 7);

    const resolvedBusLabel = cleanBusNum ? `BUS-${cleanBusNum}` : busId || 'BUS-01';
    const fallbackStartDate = startDate || records[0]?.date || `${monthStrForStatement}-01`;
    const fallbackEndDate = endDate || records[records.length - 1]?.date || `${monthStrForStatement}-30`;
    const estadoResultadosIntegral = buildMonthlyAuditStatement({
      busId: resolvedBusLabel,
      monthStr: monthStrForStatement,
      startDate: fallbackStartDate,
      endDate: fallbackEndDate,
      records,
      vtFrecCounts,
      ownerExpenses: ownerExpensesRows,
      allowBus01DemoSamples:
        (!cleanBusNum || cleanBusNum === '01') &&
        (!effectiveSocioId || effectiveSocioId === 'TODOS'),
    });

    const ao = estadoResultadosIntegral.auditoriaOperativa;
    const er = estadoResultadosIntegral.estadoResultados;
    const conc = estadoResultadosIntegral.conciliacion;

    return NextResponse.json({
      type,
      startDate,
      endDate,
      dailySummaries,
      estadoResultadosIntegral,
      anomaliasControl: estadoResultadosIntegral.anomaliasControl,
      totals: {
        production: er.ingresosBrutos,
        efectivoRuta: er.efectivoRuta,
        gastos: er.totalGastosCarretera,
        otrosGastosCarretera: er.otrosGastosCarretera,
        totalEgresosRuta: er.totalEgresosRuta,
        km: ao.kilometrosRecorridos,
        entregaCompania: er.entregaCompania,
        entregaAyudante: er.entregaEfectivoAyudante,
        tickets: er.totalTickets,
        cajaComun: er.cajaComun,
        sobrante: er.sobrante,
        dieselGasto: er.gastosDiesel,
        pctDiesel: er.pctDiesel,
        ingresoPorKm: ao.ingresoPorKm,
        dieselPorKm: ao.dieselPorKm,
        kmPorDolarDiesel: ao.kmPorDolarDiesel,
        totalEntregado: conc.totalEntregado,
        saldoALiquidar: conc.saldoCalculadoRuta,
        cuadreDelta: conc.delta,
        cuadra: conc.cuadra,
        recordCount: ao.registrosEncontrados,
        daysWorked: ao.diasRegistrados,
        daysInPeriod: ao.diasEsperados,
        expectedRecords: ao.diasEsperados,
        foundRecords: ao.registrosEncontrados,
        missingDates: ao.missingDates,
        frecProgramadas: ao.frecuenciasProgramadas,
        frecRealizadas: ao.frecuenciasRealizadas,
        frecNoRealizadas: ao.frecuenciasNoRealizadas,
        frecIngresoEspecial: ao.ingresosEspeciales,
        motivosPerdida,
        asistencia: ao.asistenciaPct / 100,
        cumplimiento: ao.cumplimientoPct / 100,
        ingresoPorFrecuencia: ao.ingresoPorFrecuencia,
        ingresoPorDia: ao.ingresoPorDiaLaborado,
        utilidadNeta: er.saldoLiquidarRuta,
        anomaliasControl: estadoResultadosIntegral.anomaliasControl,
      },
      conductorNames,
    });
  } catch (error) {
    console.error('Error fetching report:', error);
    return NextResponse.json({ error: 'Error al generar reporte' }, { status: 500 });
  }
}

// ─── Caja Común Report Handler ───
interface CajaComunTripRow {
  date: string;
  vtCode: string;
  ayudanteNombre: string;
  time: string | null;
  routeFrom: string;
  routeTo: string;
  boletos: number;
  monto: number;
  hasDetail: boolean; // true = per-trip detail, false = only daily total
}

interface CajaComunDayGroup {
  date: string;
  vtCode: string;
  ayudanteNombre: string;
  rows: CajaComunTripRow[];
  totalBoletos: number;
  totalMonto: number;
  entregaCompania: number;
  tickets: number;
}

async function handleCajaComunReport(from: string, to: string, socioId: string = '', busId: string = '') {
  // Default: current month
  let startDate = from;
  let endDate = to;
  if (!startDate || !endDate) {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    if (!startDate) startDate = `${y}-${m}-01`;
    if (!endDate) endDate = `${y}-${m}-${String(new Date(y, parseInt(m), 0).getDate()).padStart(2, '0')}`;
  }

  const where: Record<string, unknown> = {
    date: { gte: startDate, lte: endDate },
    OR: [
      { cajaComun: { gt: 0 } },
      { trips: { some: { cajaComunMonto: { gt: 0 } } } },
    ],
  };

  // Aislamiento Multi-Tenant por Socio Propietario o Unidad Física
  let effectiveSocioId = socioId;
  const cleanBusNum = busId && busId !== 'TODOS'
    ? busId.replace(/^BUS-/i, '').replace(/\D/g, '').padStart(2, '0')
    : '';

  if ((!effectiveSocioId || effectiveSocioId === 'TODOS') && busId && busId !== 'TODOS') {
    try {
      const busFound = await db.bus.findFirst({
        where: {
          OR: [
            { id: busId },
            { numeroDisco: cleanBusNum },
            { numeroDisco: busId },
          ],
        },
        select: { socioId: true },
      });
      if (busFound?.socioId) {
        effectiveSocioId = busFound.socioId;
      }
    } catch {
      /* ignore */
    }
  }

  const orFilters: Array<Record<string, unknown>> = [];

  if (cleanBusNum) {
    const busConductorTags = [
      `BUS-${cleanBusNum}`,
      `Bus ${cleanBusNum}`,
      cleanBusNum,
      String(parseInt(cleanBusNum, 10)),
    ];
    orFilters.push({ conductor: { in: busConductorTags } });
    orFilters.push({ conductor: { startsWith: `BUS-${cleanBusNum}` } });
  }

  if (effectiveSocioId && effectiveSocioId !== 'TODOS' && (!cleanBusNum || cleanBusNum === '01')) {
    const socioPersonas = await db.persona.findMany({
      where: { socioId: effectiveSocioId },
      select: { nombre: true },
    });
    const crewNames = socioPersonas.map((p) => p.nombre).filter(Boolean);
    if (crewNames.length > 0) {
      orFilters.push({
        AND: [
          { OR: [{ ayudanteNombre: { in: crewNames } }, { conductor: { in: crewNames } }] },
          { NOT: { conductor: { startsWith: 'BUS-' } } },
        ],
      });
    }
  }

  if (orFilters.length > 0) {
    where.OR = orFilters;
  } else if (
    (effectiveSocioId && effectiveSocioId !== 'TODOS') ||
    (busId && busId !== 'TODOS' && cleanBusNum !== '01')
  ) {
    where.id = 'NO_RECORDS_YET';
  }

  const records = await db.dailyRecord.findMany({
    where,
    orderBy: { date: 'asc' },
    select: {
      id: true,
      date: true,
      vtCode: true,
      ayudanteNombre: true,
      cajaComun: true,
      entregaCompania: true,
      tickets: true,
      trips: { orderBy: { order: 'asc' } },
    },
  });

  const groups: CajaComunDayGroup[] = [];

  for (const rec of records) {
    const dateFormatted = rec.date;
    const vtCode = rec.vtCode || '—';
    const ayudante = rec.ayudanteNombre || '—';

    // Trips with per-frequency detail
    const detailTrips = rec.trips.filter(t => t.cajaComunMonto > 0);

    if (detailTrips.length > 0) {
      // New format: per-frequency detail available
      const rows: CajaComunTripRow[] = detailTrips.map(t => ({
        date: dateFormatted,
        vtCode,
        ayudanteNombre: ayudante,
        time: t.time,
        routeFrom: t.routeFrom,
        routeTo: t.routeTo,
        boletos: t.cajaComunPasajeros,
        monto: t.cajaComunMonto,
        hasDetail: true,
      }));
      groups.push({
        date: dateFormatted,
        vtCode,
        ayudanteNombre: ayudante,
        rows,
        totalBoletos: rows.reduce((s, r) => s + r.boletos, 0),
        totalMonto: rows.reduce((s, r) => s + r.monto, 0),
        entregaCompania: rec.entregaCompania || 0,
        tickets: rec.tickets || 0,
      });
    } else if (rec.cajaComun > 0) {
      // Historical: only daily total available
      groups.push({
        date: dateFormatted,
        vtCode,
        ayudanteNombre: ayudante,
        rows: [{
          date: dateFormatted,
          vtCode,
          ayudanteNombre: ayudante,
          time: null,
          routeFrom: '',
          routeTo: '',
          boletos: 0,
          monto: rec.cajaComun,
          hasDetail: false,
        }],
        totalBoletos: 0,
        totalMonto: rec.cajaComun,
        entregaCompania: rec.entregaCompania || 0,
        tickets: rec.tickets || 0,
      });
    }
  }

  const grandTotalBoletos = groups.reduce((s, g) => s + g.totalBoletos, 0);
  const grandTotalMonto = groups.reduce((s, g) => s + g.totalMonto, 0);
  const grandTotalEntregaCompania = groups.reduce((s, g) => s + g.entregaCompania, 0);
  const grandTotalTickets = groups.reduce((s, g) => s + g.tickets, 0);

  return NextResponse.json({
    type: 'caja-comun',
    startDate,
    endDate,
    groups,
    totals: {
      boletos: grandTotalBoletos,
      monto: grandTotalMonto,
      entregaCompania: grandTotalEntregaCompania,
      tickets: grandTotalTickets,
      recordCount: groups.length,
    },
  });
}

async function resolveSocioAllowedBusVariants(socioId: string): Promise<string[]> {
  if (!socioId || socioId === 'TODOS') return [];
  try {
    const socioBuses = await db.bus.findMany({
      where: { socioId },
      select: { numeroDisco: true },
    });
    const discos = socioBuses.map((b) => b.numeroDisco).filter(Boolean);
    return Array.from(
      new Set(
        discos.flatMap((d) => {
          const padded = d.replace(/^BUS-/i, '').replace(/\D/g, '').padStart(2, '0');
          return [d, `BUS-${d}`, `Bus ${d}`, padded, `BUS-${padded}`, `Bus ${padded}`];
        })
      )
    );
  } catch {
    return [];
  }
}

async function handleAnnualReport(yearParam: string, socioId: string, busId: string) {
  const parsedYear = parseInt(yearParam, 10);
  const year = Number.isFinite(parsedYear) && parsedYear >= 2020 && parsedYear <= 2100
    ? parsedYear
    : new Date().getFullYear();

  const startDate = `${year}-01-01`;
  const endDate = `${year}-12-31`;

  let effectiveSocioId = socioId;
  const cleanBusNum = normalizeAnnualBusNumber(busId);

  if ((!effectiveSocioId || effectiveSocioId === 'TODOS') && busId && busId !== 'TODOS') {
    try {
      const busFound = await db.bus.findFirst({
        where: {
          OR: [
            { id: busId },
            { numeroDisco: cleanBusNum },
            { numeroDisco: busId },
          ],
        },
        select: { socioId: true },
      });
      if (busFound?.socioId) {
        effectiveSocioId = busFound.socioId;
      }
    } catch {
      /* ignore */
    }
  }

  const recordWhere: Record<string, unknown> = {
    date: { gte: startDate, lte: endDate },
  };
  const orFilters: Array<Record<string, unknown>> = [];

  if (cleanBusNum) {
    const busConductorTags = [
      `BUS-${cleanBusNum}`,
      `Bus ${cleanBusNum}`,
      cleanBusNum,
      String(parseInt(cleanBusNum, 10)),
    ];
    orFilters.push({ conductor: { in: busConductorTags } });
    orFilters.push({ conductor: { startsWith: `BUS-${cleanBusNum}` } });
  } else if (effectiveSocioId && effectiveSocioId !== 'TODOS') {
    const allowedVariants = await resolveSocioAllowedBusVariants(effectiveSocioId);
    if (allowedVariants.length > 0) {
      orFilters.push({ conductor: { in: allowedVariants } });
      allowedVariants.forEach((v) => {
        if (v.startsWith('BUS-')) {
          orFilters.push({ conductor: { startsWith: v } });
        }
      });
    }
  }

  if (effectiveSocioId && effectiveSocioId !== 'TODOS' && (!cleanBusNum || cleanBusNum === '01')) {
    const socioPersonas = await db.persona.findMany({
      where: { socioId: effectiveSocioId },
      select: { nombre: true },
    });
    const crewNames = socioPersonas.map((p) => p.nombre).filter(Boolean);
    if (crewNames.length > 0) {
      orFilters.push({
        AND: [
          { OR: [{ ayudanteNombre: { in: crewNames } }, { conductor: { in: crewNames } }] },
          { NOT: { conductor: { startsWith: 'BUS-' } } },
        ],
      });
    }
  }

  if (orFilters.length > 0) {
    recordWhere.OR = orFilters;
  } else if (
    (effectiveSocioId && effectiveSocioId !== 'TODOS') ||
    (busId && busId !== 'TODOS' && cleanBusNum !== '01')
  ) {
    recordWhere.id = 'NO_RECORDS_YET';
  }

  const expenseWhere: Record<string, unknown> = {
    expenseDate: { gte: startDate, lte: endDate },
    status: { not: 'ANULADO' },
  };
  if (cleanBusNum) {
    expenseWhere.busId = {
      in: [`BUS-${cleanBusNum}`, `Bus ${cleanBusNum}`, cleanBusNum, busId].filter(Boolean),
    };
  } else if (effectiveSocioId && effectiveSocioId !== 'TODOS') {
    const allowedVariants = await resolveSocioAllowedBusVariants(effectiveSocioId);
    if (allowedVariants.length > 0) {
      expenseWhere.busId = { in: allowedVariants };
    } else {
      expenseWhere.id = 'NO_EXPENSES_YET';
    }
  }

  const [records, ownerExpensesRows] = await Promise.all([
    db.dailyRecord.findMany({
      where: recordWhere,
      orderBy: { date: 'asc' },
      select: {
        date: true,
        production: true,
        totalGastos: true,
        tickets: true,
        entregaAyudante: true,
        entregaCompania: true,
      },
    }),
    db.ownerExpense.findMany({
      where: expenseWhere,
      orderBy: { expenseDate: 'asc' },
      select: {
        id: true,
        busId: true,
        expenseDate: true,
        category: true,
        description: true,
        provider: true,
        totalAmount: true,
        paidAmount: true,
        pendingBalance: true,
        paymentMethod: true,
        comprobanteRef: true,
        status: true,
      },
    }),
  ]);

  const resolvedBusLabel = cleanBusNum ? `BUS-${cleanBusNum}` : busId || 'BUS-01';
  const allowBus01DemoSamples =
    (!cleanBusNum || cleanBusNum === '01') &&
    (!effectiveSocioId || effectiveSocioId === 'TODOS');

  const annualSummary = buildAnnualAuditSummary({
    year,
    busId: resolvedBusLabel,
    records,
    ownerExpenses: ownerExpensesRows,
    allowBus01DemoSamples,
  });

  return NextResponse.json({
    type: 'annual',
    year,
    startDate,
    endDate,
    busId: resolvedBusLabel,
    annualSummary,
  });
}
