import { describe, expect, it } from 'bun:test';
import {
  buildMonthlyAuditStatement,
  formatUSD,
  MonthlyStatementRecordInput,
  MonthlyStatementOwnerExpenseInput,
} from '../src/lib/monthly-audit-statement';
import {
  buildOwnerIncomeStatementDocument,
  OwnerIncomeStatementData,
} from '../src/lib/generate-owner-income-pdf';

function buildExactNov2026Bus10Fixture(): MonthlyStatementRecordInput[] {
  const records: MonthlyStatementRecordInput[] = [];
  let sumProd = 0;
  let sumCC = 0;
  let sumDiesel = 0;
  let sumOtrosGastos = 0;
  let sumTickets = 0;
  let sumEntCia = 0;
  let sumEntAyu = 0;
  let sumKm = 0;

  // 29 días laborados en Noviembre 2026 (falta 2026-11-18)
  for (let day = 1; day <= 30; day++) {
    if (day === 18) continue;
    const dayStr = `2026-11-${String(day).padStart(2, '0')}`;

    const prod = day === 30 ? Number((9832.78 - sumProd).toFixed(2)) : 339.06;
    const cc = day === 30 ? Number((1100.0 - sumCC).toFixed(2)) : 37.93;
    const diesel = day === 30 ? Number((3300.0 - sumDiesel).toFixed(2)) : 113.79;
    const otros = day === 30 ? Number((1450.0 - sumOtrosGastos).toFixed(2)) : 50.0;
    const tickets = day === 30 ? Number((135.0 - sumTickets).toFixed(2)) : 4.66;
    const gastos = Number((diesel + otros).toFixed(2));
    const saldoDia = Number((prod - gastos - tickets).toFixed(2));
    const entCia = day === 30 ? Number((965.0 - sumEntCia).toFixed(2)) : 33.28;
    const entAyu = Number((saldoDia - entCia).toFixed(2));
    const km = day === 30 ? Number((9540 - sumKm).toFixed(0)) : 329;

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
    // 29 días: 6 diarias = 174; los primeros 8 días suman +1 = 182 realizadas
    const realCount = idx < 8 ? 7 : 6;
    for (let i = 0; i < realCount; i++) {
      trips.push({ tipo: 'frecuencia', income: 50 });
    }
    if (idx < 6) {
      trips.push({ tipo: 'no_realizada', motivo: 'Tráfico / Cierre vía' });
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

describe('📊 Estado de Resultados Integral de 2 Páginas y SSOT Backend (v3.61.84)', () => {
  it('1. Unifica frecuencias reales (182/188 = 96.8%, 6 especiales) y auditoría de días faltantes (29/30)', () => {
    const recordsExact188 = buildExactNov2026Bus10Fixture();
    const stmtA = buildMonthlyAuditStatement({
      busId: 'BUS-10',
      monthStr: '2026-11',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      records: recordsExact188,
    });

    expect(stmtA.auditoriaOperativa.diasEsperados).toBe(30);
    expect(stmtA.auditoriaOperativa.diasRegistrados).toBe(29);
    expect(stmtA.auditoriaOperativa.diasFaltantes).toBe(1);
    expect(stmtA.auditoriaOperativa.missingDates).toEqual(['2026-11-18']);
    expect(stmtA.auditoriaOperativa.frecuenciasRealizadas).toBe(182);
    expect(stmtA.auditoriaOperativa.frecuenciasProgramadas).toBe(188);
    expect(stmtA.auditoriaOperativa.frecuenciasNoRealizadas).toBe(6);
    expect(stmtA.auditoriaOperativa.cumplimientoPct).toBeCloseTo(96.8085, 2);

    const recordsWithEsp = buildExactNov2026Bus10Fixture();
    for (let i = 10; i < 16; i++) {
      recordsWithEsp[i].trips!.push({
        tipo: 'ingreso_especial',
        notaEspecial: 'Flete escolar',
        income: 25,
      });
    }
    const stmtB = buildMonthlyAuditStatement({
      busId: 'BUS-10',
      monthStr: '2026-11',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      records: recordsWithEsp,
    });
    expect(stmtB.auditoriaOperativa.ingresosEspeciales).toBe(6);
  });

  it('2. Corrige % de diésel dinámico (33.6% = $3,300 / $9,832.78) y métricas físicas por km/día/frec', () => {
    const records = buildExactNov2026Bus10Fixture();
    const stmt = buildMonthlyAuditStatement({
      busId: 'BUS-10',
      monthStr: '2026-11',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      records,
    });

    expect(stmt.estadoResultados.ingresosBrutos).toBe(9832.78);
    expect(stmt.estadoResultados.gastosDiesel).toBe(3300);
    expect(stmt.estadoResultados.pctDiesel).toBeCloseTo(33.5612, 2);
    expect(`${stmt.estadoResultados.pctDiesel.toFixed(1)}%`).toBe('33.6%');

    expect(stmt.estadoResultados.cajaComun).toBe(1100);
    expect(stmt.estadoResultados.efectivoRuta).toBe(8732.78);
    expect(stmt.estadoResultados.otrosGastosCarretera).toBe(1450);
    expect(stmt.estadoResultados.totalTickets).toBe(135);
    expect(stmt.estadoResultados.totalEgresosRuta).toBe(4885);

    expect(stmt.auditoriaOperativa.kilometrosRecorridos).toBe(9540);
    expect(stmt.auditoriaOperativa.ingresoPorKm).toBeCloseTo(9832.78 / 9540, 4);
    expect(stmt.auditoriaOperativa.dieselPorKm).toBeCloseTo(3300 / 9540, 4);
    expect(stmt.auditoriaOperativa.ingresoPorFrecuencia).toBeCloseTo(9832.78 / 182, 4);
    expect(stmt.auditoriaOperativa.ingresoPorDiaLaborado).toBeCloseTo(9832.78 / 29, 4);
  });

  it('3. Aplica Regla de No-Duplicidad Financiera, Cuadre Exacto (Delta $0.00) y Flujo del Socio', () => {
    const records = buildExactNov2026Bus10Fixture();
    const ownerExpenses: MonthlyStatementOwnerExpenseInput[] = [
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
      {
        id: 'exp-2',
        busId: 'BUS-10',
        expenseDate: '2026-11-12',
        category: 'ACEITES_FILTROS',
        description: 'Cambio aceite 15W40 + filtros',
        comprobanteRef: 'NV-882',
        paymentMethod: 'CREDITO_PENDIENTE',
        totalAmount: 210,
        paidAmount: 110,
        pendingBalance: 100,
        status: 'PENDIENTE',
      },
      {
        id: 'exp-ruta-dup',
        busId: 'BUS-10',
        expenseDate: '2026-11-14',
        category: 'OTROS',
        description: '[RUTA-AYUDANTE] Lavado pagado por ayudante en ruta',
        comprobanteRef: 'AYUDANTE_RUTA-14',
        paymentMethod: 'EFECTIVO',
        totalAmount: 45,
        paidAmount: 45,
        pendingBalance: 0,
        origenPago: 'AYUDANTE_RUTA',
        descontadoEnRuta: true,
        status: 'PAGADO',
      },
      {
        id: 'exp-anulado',
        busId: 'BUS-10',
        expenseDate: '2026-11-20',
        category: 'ELECTRICO',
        description: 'Batería anulada por error',
        paymentMethod: 'TRANSFERENCIA',
        totalAmount: 180,
        paidAmount: 180,
        pendingBalance: 0,
        status: 'ANULADO',
      },
      {
        id: 'demo-exp-1',
        busId: 'BUS-01',
        expenseDate: '2026-11-02',
        category: 'LLANTAS',
        description: 'Demo BUS-01',
        paymentMethod: 'TRANSFERENCIA',
        totalAmount: 999,
        paidAmount: 999,
        pendingBalance: 0,
        status: 'PAGADO',
      },
    ];

    const stmt = buildMonthlyAuditStatement({
      busId: 'BUS-10',
      monthStr: '2026-11',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      records,
      ownerExpenses,
      allowBus01DemoSamples: false,
    });

    expect(stmt.gastosSocio.totalGastosSocio).toBe(850);
    expect(stmt.gastosSocio.totalPagadoEfectivoTransf).toBe(750);
    expect(stmt.gastosSocio.totalDeudasTalleresPendientes).toBe(100);
    expect(stmt.gastosSocio.cantidadMovimientos).toBe(2);

    expect(stmt.conciliacion.delta).toBe(0);
    expect(stmt.conciliacion.cuadra).toBe(true);
    expect(stmt.conciliacion.estado).toBe('CUADRE_EXACTO');

    expect(stmt.estadoResultados.saldoLiquidarRuta).toBe(4947.78);
    expect(stmt.estadoResultados.entregaCompania).toBe(965);
    expect(stmt.estadoResultados.entregaEfectivoAyudante).toBe(3982.78);
    expect(stmt.estadoResultados.utilidadNetaFinal).toBe(4097.78);
    expect(stmt.conciliacion.flujoSocio.recibidoEnManoAyudante).toBe(3982.78);
    expect(stmt.conciliacion.flujoSocio.retenidoCompania).toBe(965);
    expect(stmt.conciliacion.flujoSocio.descontadoGastosDirectos).toBe(850);
    expect(stmt.conciliacion.flujoSocio.saldoNetoFinalConsolidado).toBe(4097.78);
  });

  it('4. Anexo de Trazabilidad Diaria (Página 2) incluye 30 días, marca el 18/11 en ámbar y cuadra al centavo con Página 1', () => {
    const records = buildExactNov2026Bus10Fixture();
    const stmt = buildMonthlyAuditStatement({
      busId: 'BUS-10',
      monthStr: '2026-11',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      records,
    });

    expect(stmt.anexoDiario).toHaveLength(30);
    expect(stmt.anexoDiario[0].fecha).toBe('2026-11-01');
    expect(stmt.anexoDiario[29].fecha).toBe('2026-11-30');

    const missingRow = stmt.anexoDiario.find((r) => r.fecha === '2026-11-18');
    expect(missingRow?.tieneRegistro).toBe(false);
    expect(missingRow?.mensajeAuditor).toBe('SIN REGISTRO DE CAJA / PENDIENTE DE AUDITORÍA');

    const sumProd = Number(
      stmt.anexoDiario.reduce((s, r) => s + r.produccionBruta, 0).toFixed(2)
    );
    const sumEgr = Number(
      stmt.anexoDiario.reduce((s, r) => s + r.egresosRuta, 0).toFixed(2)
    );
    const sumEntCia = Number(
      stmt.anexoDiario.reduce((s, r) => s + r.entregaCompania, 0).toFixed(2)
    );
    const sumEntAyu = Number(
      stmt.anexoDiario.reduce((s, r) => s + r.entregaAyudante, 0).toFixed(2)
    );
    const sumEntTot = Number(
      stmt.anexoDiario.reduce((s, r) => s + r.totalEntregado, 0).toFixed(2)
    );
    const sumKm = Number(
      stmt.anexoDiario.reduce((s, r) => s + r.kmRecorridos, 0).toFixed(2)
    );

    expect(sumProd).toBe(stmt.estadoResultados.ingresosBrutos);
    expect(sumEgr).toBe(stmt.estadoResultados.totalEgresosRuta);
    expect(sumEntCia).toBe(stmt.estadoResultados.entregaCompania);
    expect(sumEntAyu).toBe(stmt.estadoResultados.entregaEfectivoAyudante);
    expect(sumEntTot).toBe(stmt.estadoResultados.totalEntregado);
    expect(sumKm).toBe(stmt.auditoriaOperativa.kilometrosRecorridos);

    expect(stmt.totalesAnexo.produccionBruta).toBe(sumProd);
    expect(stmt.totalesAnexo.egresosRuta).toBe(sumEgr);
    expect(stmt.totalesAnexo.totalEntregado).toBe(sumEntTot);
    expect(stmt.totalesAnexo.kmRecorridos).toBe(sumKm);
  });

  it('5. Estandariza formato USD ($0,000.00) y genera PDF integral de exactamente 2 páginas sin números duros', async () => {
    expect(formatUSD(9832.78)).toBe('$9,832.78');
    expect(formatUSD(-150.5)).toBe('-$150.50');
    expect(formatUSD(3300)).toBe('$3,300.00');
    expect(formatUSD(0)).toBe('$0.00');

    const records = buildExactNov2026Bus10Fixture();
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

    const pdfText = doc.output();
    expect(pdfText.length).toBeGreaterThan(5000);
    expect(pdfText).toContain('33.6%');
    expect(pdfText).toContain('$9,832.78');
    expect(pdfText).toContain('96.8%');
    expect(pdfText).toContain('CUADRE EXACTO');
    expect(pdfText).toContain('SIN REGISTRO DE CAJA');
    expect(pdfText).not.toContain('195 Frecuencias');
    expect(pdfText).not.toContain('29.9%');
    expect(pdfText).not.toContain('S/ ');
  });
});
