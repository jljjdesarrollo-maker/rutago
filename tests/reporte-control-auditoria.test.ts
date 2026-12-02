import { describe, expect, it } from 'bun:test';
import {
  buildMonthlyAuditStatement,
  formatUSD,
  MonthlyStatementRecordInput,
  REPORT_BUILD_VERSION,
} from '../src/lib/monthly-audit-statement';
import {
  buildOwnerIncomeStatementDocument,
  OwnerIncomeStatementData,
} from '../src/lib/generate-owner-income-pdf';
import {
  buildReportPDFDocument,
  ReportData,
} from '../src/lib/generate-report-pdf';

function buildNov2026ControlFixture(options?: {
  withAnomalies?: boolean;
  withFrecCeroOnNov25?: boolean;
}): MonthlyStatementRecordInput[] {
  const withAnomalies = options?.withAnomalies ?? false;
  const withFrecCeroOnNov25 = options?.withFrecCeroOnNov25 ?? false;
  const records: MonthlyStatementRecordInput[] = [];
  let sumProd = 0;
  let sumCC = 0;
  let sumDiesel = 0;
  let sumOtrosGastos = 0;
  let sumTickets = 0;
  let sumEntCia = 0;
  let sumEntAyu = 0;
  let sumKm = 0;

  for (let day = 1; day <= 30; day++) {
    if (day === 18) continue; // Día faltante sin cierre de caja
    const dayStr = `2026-11-${String(day).padStart(2, '0')}`;

    let prod = day === 30 ? Number((9832.78 - sumProd).toFixed(2)) : 339.06;
    const cc = day === 30 ? Number((1100.0 - sumCC).toFixed(2)) : 37.93;
    let diesel = day === 30 ? Number((3300.0 - sumDiesel).toFixed(2)) : 113.79;
    let otros = day === 30 ? Number((1450.0 - sumOtrosGastos).toFixed(2)) : 50.0;
    let tickets = day === 30 ? Number((135.0 - sumTickets).toFixed(2)) : 4.66;
    let gastos = Number((diesel + otros).toFixed(2));
    let saldoDia = Number((prod - gastos - tickets).toFixed(2));
    let entCia = day === 30 ? Number((965.0 - sumEntCia).toFixed(2)) : 33.28;
    let entAyu = Number((saldoDia - entCia).toFixed(2));
    let km = day === 30 ? Number((9540 - sumKm).toFixed(0)) : 329;

    if (withAnomalies) {
      if (day === 1) {
        prod = 375.5;
        km = 0;
      } else if (day === 12) {
        km = 97;
      } else if (day === 14) {
        km = 750;
      } else if (day === 15) {
        prod = 300.0;
        diesel = 160.0;
        otros = 55.0;
        tickets = 10.0;
        gastos = 215.0;
        saldoDia = 75.0;
        entCia = 25.0;
        entAyu = 50.0;
      }
      if (day === 3 || day === 24 || day === 25) {
        entCia = 0;
        entAyu = saldoDia;
      }
    }

    sumProd = Number((sumProd + prod).toFixed(2));
    sumCC = Number((sumCC + cc).toFixed(2));
    sumDiesel = Number((sumDiesel + diesel).toFixed(2));
    sumOtrosGastos = Number((sumOtrosGastos + otros).toFixed(2));
    sumTickets = Number((sumTickets + tickets).toFixed(2));
    sumEntCia = Number((sumEntCia + entCia).toFixed(2));
    sumEntAyu = Number((sumEntAyu + entAyu).toFixed(2));
    sumKm += km;

    const idx = records.length;
    const trips: MonthlyStatementRecordInput['trips'] = [];
    if (withFrecCeroOnNov25 && day === 25) {
      // Caso reportado: 25/11/2026 con producción > 0 y km > 0 pero 0 frecuencias
    } else {
      const realCount = idx < 8 ? 7 : 6;
      for (let i = 0; i < realCount; i++) {
        trips.push({ tipo: 'frecuencia', income: 50 });
      }
      if (idx < 6) {
        trips.push({ tipo: 'no_realizada', motivo: 'Tráfico / Cierre vía' });
      }
    }

    records.push({
      id: `rec-${dayStr}`,
      date: dayStr,
      vtCode: 'VT01',
      km: String(km),
      production: prod,
      totalGastos: gastos,
      tickets,
      cajaComun: cc,
      sobrante: 0,
      entregaCompania: entCia,
      entregaAyudante: entAyu,
      trips,
      expenses: [
        { description: 'Combustible Diésel estación', amount: diesel },
        { description: 'Alimentación chofer y ayudante', amount: otros },
      ],
    });
  }

  return records;
}

function buildReportDataFromStatement(
  records: MonthlyStatementRecordInput[],
  stmt: ReturnType<typeof buildMonthlyAuditStatement>
): ReportData {
  const ao = stmt.auditoriaOperativa;
  const er = stmt.estadoResultados;
  const conc = stmt.conciliacion;

  return {
    type: 'mensual',
    startDate: stmt.startDate,
    endDate: stmt.endDate,
    busId: stmt.busId,
    estadoResultadosIntegral: stmt,
    anomaliasControl: stmt.anomaliasControl,
    dailySummaries: records.map((r) => ({
      date: r.date,
      records: [r],
      count: 1,
      totalProduction: r.production || 0,
      totalGastos: r.totalGastos || 0,
      totalKm: parseFloat(r.km || '0') || 0,
      totalEntregaCompania: r.entregaCompania || 0,
      totalEntregaAyudante: r.entregaAyudante || 0,
      totalTickets: r.tickets || 0,
      totalCajaComun: r.cajaComun || 0,
      totalSobrante: r.sobrante || 0,
      totalEgresosRuta: (r.totalGastos || 0) + (r.tickets || 0),
    })),
    totals: {
      production: er.ingresosBrutos,
      gastos: er.totalGastosCarretera,
      km: ao.kilometrosRecorridos,
      entregaCompania: er.entregaCompania,
      entregaAyudante: er.entregaEfectivoAyudante,
      tickets: er.totalTickets,
      cajaComun: er.cajaComun,
      sobrante: er.sobrante,
      recordCount: ao.registrosEncontrados,
      daysWorked: ao.diasRegistrados,
      daysInPeriod: ao.diasEsperados,
      expectedRecords: ao.diasEsperados,
      foundRecords: ao.diasRegistrados,
      missingDates: ao.missingDates,
      dieselGasto: er.gastosDiesel,
      pctDiesel: er.pctDiesel,
      ingresoPorKm: ao.ingresoPorKm,
      kmPorDolarDiesel: ao.kmPorDolarDiesel,
      totalEntregado: conc.totalEntregado,
      saldoALiquidar: conc.saldoCalculadoRuta,
      cuadreDelta: conc.delta,
      cuadra: conc.cuadra,
      frecProgramadas: ao.frecuenciasProgramadas,
      frecRealizadas: ao.frecuenciasRealizadas,
      frecNoRealizadas: ao.frecuenciasNoRealizadas,
      frecIngresoEspecial: ao.ingresosEspeciales,
      asistencia: ao.asistenciaPct / 100,
      cumplimiento: ao.cumplimientoPct / 100,
      ingresoPorFrecuencia: ao.ingresoPorFrecuencia,
      ingresoPorDia: ao.ingresoPorDiaLaborado,
      utilidadNeta: er.saldoLiquidarRuta,
      anomaliasControl: stmt.anomaliasControl,
    },
  };
}

describe('🚌 Reporte de Control Transporte y Estado de Resultados Integral (v3.61.85)', () => {
  it('1. Estandariza moneda USD con Intl.NumberFormat ($ siempre a la izquierda) y paridad 1:1 SSOT', () => {
    expect(formatUSD(0)).toBe('$0.00');
    expect(formatUSD(157.75)).toBe('$157.75');
    expect(formatUSD(-157.75)).toBe('-$157.75');
    expect(formatUSD(8923.23)).toBe('$8,923.23');
    expect(formatUSD(9832.78, { signed: true })).toBe('+$9,832.78');

    const records = buildNov2026ControlFixture({ withAnomalies: false });
    const stmt = buildMonthlyAuditStatement({
      busId: 'BUS-10',
      monthStr: '2026-11',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      records,
      ownerExpenses: [],
    });

    expect(stmt.auditoriaOperativa.frecuenciasRealizadas).toBe(182);
    expect(stmt.auditoriaOperativa.frecuenciasProgramadas).toBe(188);
    expect(stmt.auditoriaOperativa.cumplimientoPct).toBeCloseTo(96.8, 1);
    expect(stmt.estadoResultados.ingresosBrutos).toBeCloseTo(9832.78, 2);
    expect(stmt.estadoResultados.gastosDiesel).toBeCloseTo(3300.0, 2);
    expect(stmt.estadoResultados.pctDiesel).toBeCloseTo(33.56, 1);
    expect(stmt.auditoriaOperativa.kmPorDolarDiesel).toBeCloseTo(9540 / 3300, 2);
  });

  it('2. Detecta anomalías completas incluyendo FREC = 0 el 25/11/2026 con producción > 0 y km > 0', () => {
    const records = buildNov2026ControlFixture({
      withAnomalies: true,
      withFrecCeroOnNov25: true,
    });
    const stmt = buildMonthlyAuditStatement({
      busId: 'BUS-10',
      monthStr: '2026-11',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      records,
      ownerExpenses: [],
    });

    const anom = stmt.anomaliasControl;
    expect(anom.diasFaltantes).toEqual(['2026-11-18']);
    expect(anom.kmCeroDias.map((d) => d.fecha)).toEqual(['2026-11-01']);
    expect(anom.kmAtipicosDias.map((d) => d.fecha)).toEqual(['2026-11-12', '2026-11-14']);
    expect(anom.frecCeroDias.map((d) => d.fecha)).toEqual(['2026-11-25']);
    expect(anom.gastoAltoDias.map((d) => d.fecha)).toContain('2026-11-15');
    expect(anom.sinEntregaCompaniaDias.map((d) => d.fecha)).toEqual([
      '2026-11-03',
      '2026-11-24',
      '2026-11-25',
    ]);

    const row25 = stmt.anexoDiario.find((r) => r.fecha === '2026-11-25')!;
    expect(row25.produccionBruta).toBeGreaterThan(0);
    expect(row25.kmRecorridos).toBeGreaterThan(0);
    expect(row25.frecRealizadas).toBe(0);
    expect(row25.alertas).toContain('FREC = 0');
    expect(row25.alertas).toContain('SIN ENT. CÍA');
  });

  it('3. Estado de Resultados PDF: alinea Frenos y Rodaje ($0.00 vs Sin movimiento), formato USD y alerta 25/11/2026', async () => {
    const records = buildNov2026ControlFixture({
      withAnomalies: true,
      withFrecCeroOnNov25: true,
    });
    const stmt = buildMonthlyAuditStatement({
      busId: 'BUS-10',
      monthStr: '2026-11',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      records,
      ownerExpenses: [
        {
          id: 'exp-1',
          busId: 'BUS-10',
          expenseDate: '2026-11-05',
          category: 'LLANTAS',
          description: '2 Llantas traseras Westlake',
          comprobanteRef: 'FAC-001-4421',
          paymentMethod: 'TRANSFERENCIA',
          totalAmount: 640,
          paidAmount: 640,
          pendingBalance: 0,
          status: 'PAGADO',
        },
      ],
    });

    const data: OwnerIncomeStatementData = {
      busId: stmt.busId,
      monthStr: stmt.monthStr,
      monthFormatted: stmt.monthFormatted,
      routeData: {
        totalProduccionBruta: stmt.estadoResultados.ingresosBrutos,
        efectivoRuta: stmt.estadoResultados.efectivoRuta,
        cajaComun: stmt.estadoResultados.cajaComun,
        sobrante: stmt.estadoResultados.sobrante,
        totalEgresosRuta: stmt.estadoResultados.totalEgresosRuta,
        gastosRutaDetalle: {
          diesel: stmt.estadoResultados.gastosDiesel,
          otrosGastosCarretera: stmt.estadoResultados.otrosGastosCarretera,
          totalGastosCarretera: stmt.estadoResultados.totalGastosCarretera,
          totalTickets: stmt.estadoResultados.totalTickets,
        },
        entregas: {
          entregaAyudante: stmt.estadoResultados.entregaEfectivoAyudante,
          entregaCompania: stmt.estadoResultados.entregaCompania,
          totalEntregado: stmt.estadoResultados.totalEntregado,
        },
        kilometrosRecorridos: stmt.auditoriaOperativa.kilometrosRecorridos,
        frecuenciasRealizadas: stmt.auditoriaOperativa.frecuenciasRealizadas,
      },
      ownerExpenses: {
        categories: stmt.gastosSocio.categories,
        totalGastosSocio: stmt.gastosSocio.totalGastosSocio,
        totalPagadoEfectivoTransf: stmt.gastosSocio.totalPagadoEfectivoTransf,
        totalDeudasTalleresPendientes: stmt.gastosSocio.totalDeudasTalleresPendientes,
      },
      saldoLiquidarRuta: stmt.estadoResultados.saldoLiquidarRuta,
      entregaEfectivoAyudante: stmt.estadoResultados.entregaEfectivoAyudante,
      retencionCompania: stmt.estadoResultados.entregaCompania,
      utilidadNetaRealBolsillo: stmt.estadoResultados.utilidadNetaBolsillo,
      utilidadNetaConsolidada: stmt.estadoResultados.utilidadNetaFinal,
      margenUtilidadPorcentaje: stmt.estadoResultados.margenUtilidadFinalPct,
      statement: stmt,
    };

    const g = globalThis as Record<string, any>;
    if (!g.window) g.window = {};
    if (typeof g.window.atob !== 'function') g.window.atob = globalThis.atob.bind(globalThis);
    if (typeof g.window.btoa !== 'function') g.window.btoa = globalThis.btoa.bind(globalThis);
    const { jsPDF } = await import('jspdf/dist/jspdf.es.min.js');
    const doc = await buildOwnerIncomeStatementDocument(data, jsPDF);

    expect(doc.getNumberOfPages()).toBe(2);

    const page1Stream = Array.isArray((doc.internal as any).pages?.[1])
      ? (doc.internal as any).pages[1].join('\n')
      : String((doc.internal as any).pages?.[1] || '');
    const page2Stream = Array.isArray((doc.internal as any).pages?.[2])
      ? (doc.internal as any).pages[2].join('\n')
      : String((doc.internal as any).pages?.[2] || '');

    // Verificar Frenos y Rodaje y separacion estricta entre Saldo Deuda ($0.00) y Detalle (Sin movimiento en el periodo)
    expect(page1Stream).toContain('(Frenos y Rodaje)');
    expect(page1Stream).toContain('(Sin movimiento en el periodo)');
    // Verificar alerta 25/11/2026 con 0 frecuencias
    expect(page1Stream).toContain('25/11/2026');
    expect(page2Stream).toContain('0 \\(!\\)');
    expect(page2Stream).toContain('25/11/2026');
    // Ningun simbolo "$" al final de cifra (ej. 157.75$)
    expect(page2Stream).not.toMatch(/\d\$\)/);
    expect(page1Stream).not.toContain('S/');
    expect(page2Stream).not.toContain('S/');
  });

  it('4. Reporte de Control PDF: tarjetas 1-5 ajustadas, tabla fija de 10 cols sin columnas vacías y 2 firmas limpias', async () => {
    const records = buildNov2026ControlFixture({
      withAnomalies: true,
      withFrecCeroOnNov25: true,
    });
    const stmt = buildMonthlyAuditStatement({
      busId: 'BUS-10',
      monthStr: '2026-11',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      records,
      ownerExpenses: [],
    });

    // Probar montos específicos mencionados por el usuario dentro de las tarjetas
    const reportData = buildReportDataFromStatement(records, stmt);
    reportData.totals.production = 9832.78;
    reportData.totals.cajaComun = 909.55;
    reportData.totals.gastos = 6094.25;
    reportData.totals.tickets = 130.5;
    reportData.totals.entregaCompania = 779.05;
    reportData.totals.entregaAyudante = 2828.98;
    reportData.estadoResultadosIntegral = {
      ...stmt,
      estadoResultados: {
        ...stmt.estadoResultados,
        ingresosBrutos: 9832.78,
        efectivoRuta: 8923.23,
        cajaComun: 909.55,
        totalGastosCarretera: 6094.25,
        totalTickets: 130.5,
        totalEgresosRuta: 6224.75,
        entregaCompania: 779.05,
        entregaEfectivoAyudante: 2828.98,
        totalEntregado: 3608.03,
        saldoLiquidarRuta: 3608.03,
      },
      conciliacion: {
        ...stmt.conciliacion,
        ingresosBrutos: 9832.78,
        egresosRuta: 6224.75,
        saldoCalculadoRuta: 3608.03,
        entregaCompania: 779.05,
        entregaAyudante: 2828.98,
        totalEntregado: 3608.03,
        delta: 0,
        cuadra: true,
      },
    };

    const g = globalThis as Record<string, any>;
    if (!g.window) g.window = {};
    if (typeof g.window.atob !== 'function') g.window.atob = globalThis.atob.bind(globalThis);
    if (typeof g.window.btoa !== 'function') g.window.btoa = globalThis.btoa.bind(globalThis);

    const { jsPDF } = await import('jspdf/dist/jspdf.es.min.js');
    const doc = await buildReportPDFDocument(reportData, jsPDF);

    const totalPages = doc.getNumberOfPages();
    expect(totalPages).toBeGreaterThanOrEqual(2);

    const pdfText = doc.output();
    expect(pdfText.length).toBeGreaterThan(5000);

    // 1. Cero "S/" y todos los montos exactos de tarjetas presentes en USD
    expect(pdfText).not.toContain('S/');
    expect(pdfText).toContain('$8,923.23');
    expect(pdfText).toContain('$909.55');
    expect(pdfText).toContain('$6,094.25');
    expect(pdfText).toContain('$130.50');
    expect(pdfText).toContain('$779.05');
    expect(pdfText).toContain('$2,828.98');
    expect(pdfText).toContain('($9,832.78)');
    expect(pdfText).not.toContain('(195)');

    // 2. Bloque de alertas y anomalias detectadas
    expect(pdfText).toContain('7. ALERTAS Y ANOMALIAS DETECTADAS');
    expect(pdfText).toContain('18/11/2026 sin registro de caja');
    expect(pdfText).toContain('SIN REGISTRO DE CAJA / PENDIENTE DE AUDITORIA');
    expect(pdfText).toContain('KM = 0');
    expect(pdfText).toContain('FREC = 0');
    expect(pdfText).toContain('GASTO>70%');
    expect(pdfText).toContain('SIN CIA');
    expect(pdfText).toContain('km/$');

    // 3. Cabecera fija de 10 columnas en pagina 1 y pagina 2+
    const expectedHeaders = [
      'Fecha',
      'Frec.',
      'Prod. Bruta',
      'Egresos Ruta',
      'Ent. Cia',
      'Ent. Ayudante',
      'Total Ent.',
      'Km',
      'Ingreso/Km',
      'Alerta',
    ];
    const page2Content = Array.isArray((doc.internal as any).pages?.[2])
      ? (doc.internal as any).pages[2].join('\n')
      : String((doc.internal as any).pages?.[2] || '');

    for (const h of expectedHeaders) {
      expect(page2Content).toContain(`(${h})`);
    }

    // Todas las fechas del mes (01/11/2026 al 30/11/2026) presentes
    for (let d = 1; d <= 30; d++) {
      const dd = String(d).padStart(2, '0');
      expect(pdfText).toContain(`(${dd}/11/2026)`);
    }

    // 4. Pie de firmas limpio con exactamente 2 bloques
    expect(pdfText).toContain('Responsable de Operaciones / Despacho');
    expect(pdfText).toContain('Auditoria / Administracion');
    expect(pdfText).not.toContain('Firma Conductor');
    expect(pdfText).not.toContain('Firma Ayudante');
    expect(pdfText).not.toContain('Firma Recaudador');
    expect(pdfText).not.toContain('Firmaffihecanlyniauditor');
    expect(pdfText).toMatch(/Versi[oó]n: v3\.61\.86 \| Generado: \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/);
  });

  it('5. Estado de Resultados PDF (v3.61.86): separación vertical limpia alerta->Sección 2, $ a la izquierda y sello versión/hora', async () => {
    const records = buildNov2026ControlFixture({ withAnomalies: true, withFrecCeroOnNov25: true });
    const idx25 = records.findIndex((r) => r.date === '2026-11-25');
    if (idx25 >= 0) {
      records[idx25] = {
        ...records[idx25],
        production: 194.5,
        cajaComun: 19.75,
        totalGastos: 126.5,
        tickets: 10,
        entregaCompania: 19.75,
        entregaAyudante: 38.25,
        km: '210',
        expenses: [{ description: 'Combustible Diésel estación', amount: 115.2 }],
      };
    }
    const idx01 = records.findIndex((r) => r.date === '2026-11-01');
    if (idx01 >= 0) {
      records[idx01] = {
        ...records[idx01],
        totalGastos: 177.1,
        entregaAyudante: 179.3,
        expenses: [{ description: 'Combustible Diésel estación', amount: 114.5 }],
      };
    }
    const idx02 = records.findIndex((r) => r.date === '2026-11-02');
    if (idx02 >= 0) {
      records[idx02] = {
        ...records[idx02],
        totalGastos: 136.15,
        tickets: 0,
      };
    }

    const stmt = buildMonthlyAuditStatement({
      busId: 'BUS-10',
      monthStr: '2026-11',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      records,
      ownerExpenses: [],
    });

    const ownerData: OwnerIncomeStatementData = {
      busId: stmt.busId,
      monthStr: stmt.monthStr,
      monthFormatted: stmt.monthFormatted,
      routeData: {
        totalProduccionBruta: stmt.estadoResultados.ingresosBrutos,
        efectivoRuta: stmt.estadoResultados.efectivoRuta,
        cajaComun: stmt.estadoResultados.cajaComun,
        sobrante: stmt.estadoResultados.sobrante,
        totalEgresosRuta: stmt.estadoResultados.totalEgresosRuta,
        gastosRutaDetalle: {
          diesel: stmt.estadoResultados.gastosDiesel,
          otrosGastosCarretera: stmt.estadoResultados.otrosGastosCarretera,
          totalGastosCarretera: stmt.estadoResultados.totalGastosCarretera,
          totalTickets: stmt.estadoResultados.totalTickets,
        },
        entregas: {
          entregaAyudante: stmt.estadoResultados.entregaEfectivoAyudante,
          entregaCompania: stmt.estadoResultados.entregaCompania,
          totalEntregado: stmt.estadoResultados.totalEntregado,
        },
        kilometrosRecorridos: stmt.auditoriaOperativa.kilometrosRecorridos,
        frecuenciasRealizadas: stmt.auditoriaOperativa.frecuenciasRealizadas,
      },
      ownerExpenses: {
        categories: stmt.gastosSocio.categories,
        totalGastosSocio: stmt.gastosSocio.totalGastosSocio,
        totalPagadoEfectivoTransf: stmt.gastosSocio.totalPagadoEfectivoTransf,
        totalDeudasTalleresPendientes: stmt.gastosSocio.totalDeudasTalleresPendientes,
      },
      saldoLiquidarRuta: stmt.estadoResultados.saldoLiquidarRuta,
      entregaEfectivoAyudante: stmt.estadoResultados.entregaEfectivoAyudante,
      retencionCompania: stmt.estadoResultados.entregaCompania,
      utilidadNetaRealBolsillo: stmt.estadoResultados.utilidadNetaBolsillo,
      utilidadNetaConsolidada: stmt.estadoResultados.utilidadNetaFinal,
      margenUtilidadPorcentaje: stmt.estadoResultados.margenUtilidadFinalPct,
      statement: stmt,
    };

    const g = globalThis as Record<string, any>;
    if (!g.window) g.window = {};
    if (typeof g.window.atob !== 'function') g.window.atob = globalThis.atob.bind(globalThis);
    if (typeof g.window.btoa !== 'function') g.window.btoa = globalThis.btoa.bind(globalThis);

    const { jsPDF } = await import('jspdf/dist/jspdf.es.min.js');
    const doc = await buildOwnerIncomeStatementDocument(ownerData, jsPDF);

    expect(doc.getNumberOfPages()).toBe(2);
    const page1Stream = Array.isArray((doc.internal as any).pages?.[1])
      ? (doc.internal as any).pages[1].join('\n')
      : String((doc.internal as any).pages?.[1] || '');
    const page2Stream = Array.isArray((doc.internal as any).pages?.[2])
      ? (doc.internal as any).pages[2].join('\n')
      : String((doc.internal as any).pages?.[2] || '');

    // 1. Verificar separación vertical real entre alerta roja y título Sección 2 (coordenadas PDF bottom-up en pt)
    const alertMatch = page1Stream.match(
      /([\d.]+)\s+([\d.]+)\s+Td\s*\(Revisi[oó]n operativa: Producción y Km registrados con 0 frecuencias/
    );
    const sec2Match = page1Stream.match(
      /([\d.]+)\s+([\d.]+)\s+Td\s*\(2\. ESTADO DE RESULTADOS INTEGRAL Y LIQUIDACIÓN NETA DEL SOCIO\)/
    );
    expect(alertMatch).not.toBeNull();
    expect(sec2Match).not.toBeNull();
    const alertTextY = parseFloat(alertMatch![2]);
    const sec2TitleY = parseFloat(sec2Match![2]);
    expect(alertTextY - sec2TitleY).toBeGreaterThanOrEqual(25);

    // 2. Verificar "$" siempre a la izquierda en Página 2 (ningún dígito seguido de "$")
    expect(page2Stream).not.toMatch(/\d\$\)/);
    expect(page2Stream).toContain('($194.50)');
    expect(page2Stream).toContain('($136.50)');
    expect(page2Stream).toContain('($179.30)');
    expect(page2Stream).toContain('($136.15)');
    expect(page2Stream).toContain('($19.75)');

    // 3. Verificar sello de versión y hora de exportación en ambas páginas
    const stampRegex = new RegExp(
      `Versión: ${REPORT_BUILD_VERSION.replace('.', '\\.')} \\| Generado: \\d{2}/\\d{2}/\\d{4} \\d{2}:\\d{2}`
    );
    expect(page1Stream).toMatch(stampRegex);
    expect(page2Stream).toMatch(stampRegex);
  });
});
