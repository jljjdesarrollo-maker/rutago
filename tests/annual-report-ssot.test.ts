import { describe, expect, test } from 'bun:test';
import fs from 'fs';
import path from 'path';
import {
  buildAnnualAuditSummary,
  normalizeAnnualBusNumber,
} from '../src/lib/owner-annual-summary';
import {
  buildMonthlyAuditStatement,
  formatUSD,
} from '../src/lib/monthly-audit-statement';

describe('📊 CIERRE ANUAL SSOT Y NO-DUPLICIDAD CONTABLE (v3.61.89)', () => {
  test('1. Procesa los 12 meses incluyendo Marzo-Junio, Octubre y Noviembre desde DailyRecord reales', () => {
    const summary = buildAnnualAuditSummary({
      year: 2026,
      busId: 'BUS-01',
      records: [
        { date: '2026-03-10', production: 450, totalGastos: 120, tickets: 15, entregaAyudante: 250, entregaCompania: 65 },
        { date: '2026-05-14', production: 600, totalGastos: 180, tickets: 20, entregaAyudante: 300, entregaCompania: 100 },
        { date: '2026-10-05', production: 5000, totalGastos: 1800, tickets: 100, entregaAyudante: 2300, entregaCompania: 800 },
        { date: '2026-11-18', production: 9832.78, totalGastos: 3300, tickets: 200, entregaAyudante: 4932.78, entregaCompania: 1400 },
      ],
      ownerExpenses: [
        {
          id: 'EXP-SOCIO-MAY',
          busId: 'BUS-01',
          expenseDate: '2026-05-20',
          category: 'FRENOS_RODAJE',
          description: 'Cambio de tambores',
          totalAmount: 179,
          paymentMethod: 'TRANSFERENCIA',
          status: 'PAGADO',
          origenPago: 'SOCIO_DIRECTO',
        },
        {
          id: 'EXP-SOCIO-NOV',
          busId: 'BUS-01',
          expenseDate: '2026-11-22',
          category: 'ACEITES_FILTROS',
          description: 'Lubricante motor',
          totalAmount: 906,
          paymentMethod: 'TRANSFERENCIA',
          status: 'PAGADO',
          origenPago: 'SOCIO_DIRECTO',
        },
      ],
      allowBus01DemoSamples: false,
    });

    expect(summary.months).toHaveLength(12);
    expect(summary.activeMonthsCount).toBe(4);

    const mar = summary.months[2];
    expect(mar.monthName).toBe('Marzo');
    expect(mar.produccionRuta).toBe(450);
    expect(mar.egresosRuta).toBe(135);
    expect(mar.entregadoRuta).toBe(315);

    const may = summary.months[4];
    expect(may.monthName).toBe('Mayo');
    expect(may.entregadoRuta).toBe(400);
    expect(may.gastosSocio).toBe(179);
    expect(may.utilidadNeta).toBe(221);

    const oct = summary.months[9];
    expect(oct.monthName).toBe('Octubre');
    expect(oct.produccionRuta).toBe(5000);
    expect(oct.entregadoRuta).toBe(3100);

    const nov = summary.months[10];
    expect(nov.monthName).toBe('Noviembre');
    expect(nov.produccionRuta).toBe(9832.78);
    expect(nov.entregadoRuta).toBe(6332.78);
    expect(nov.gastosSocio).toBe(906);
    expect(nov.utilidadNeta).toBe(5426.78);

    expect(summary.totalProduccionRuta).toBe(15882.78);
    expect(summary.totalGastosSocio).toBe(1085);
    expect(summary.totalUtilidadNeta).toBe(9062.78);
    expect(summary.bestMonth).toBe('Noviembre ($5,426.78)');
    expect(summary.highestExpenseMonth).toBe('Noviembre ($906.00)');
  });

  test('2. Aplica Regla de No-Duplicidad: excluye ANULADO, AYUDANTE_RUTA y muestras demo no autorizadas', () => {
    const summary = buildAnnualAuditSummary({
      year: 2026,
      busId: 'BUS-01',
      records: [
        { date: '2026-10-10', production: 1000, totalGastos: 300, tickets: 0, entregaAyudante: 700, entregaCompania: 0 },
      ],
      ownerExpenses: [
        {
          id: 'EXP-DIRECT',
          busId: 'BUS-01',
          expenseDate: '2026-10-11',
          category: 'PAGOS_COMPANIA',
          description: 'Cuota mensual administrativa',
          totalAmount: 90,
          paymentMethod: 'TRANSFERENCIA',
          status: 'PAGADO',
          origenPago: 'SOCIO_DIRECTO',
        },
        {
          id: 'EXP-ANULADO',
          busId: 'BUS-01',
          expenseDate: '2026-10-12',
          category: 'OTROS',
          description: 'Error digitado',
          totalAmount: 500,
          paymentMethod: 'TRANSFERENCIA',
          status: 'ANULADO',
          origenPago: 'SOCIO_DIRECTO',
        },
        {
          id: 'EXP-RUTA-1',
          busId: 'BUS-01',
          expenseDate: '2026-10-13',
          category: 'FRENOS_RODAJE',
          description: 'Zapatas [RUTA-AYUDANTE]',
          totalAmount: 110,
          paymentMethod: 'EFECTIVO',
          status: 'PAGADO',
          origenPago: 'AYUDANTE_RUTA',
          descontadoEnRuta: true,
        },
        {
          id: 'EXP-RUTA-2',
          busId: 'BUS-01',
          expenseDate: '2026-10-14',
          category: 'OTROS',
          description: 'Pago chofer liquidado en ruta',
          totalAmount: 80,
          paymentMethod: 'EFECTIVO',
          comprobanteRef: 'AYUDANTE_RUTA',
          status: 'PAGADO',
        },
        {
          id: 'EXP-AUG-01',
          busId: 'BUS-01',
          expenseDate: '2026-08-05',
          category: 'PAGOS_COMPANIA',
          description: 'Muestra demo',
          totalAmount: 55,
          paymentMethod: 'TRANSFERENCIA',
          status: 'PAGADO',
        },
        {
          id: 'demo-exp-99',
          busId: 'BUS-01',
          expenseDate: '2026-09-01',
          category: 'OTROS',
          description: 'Demo local',
          totalAmount: 100,
          paymentMethod: 'TRANSFERENCIA',
          status: 'PAGADO',
        },
      ],
      allowBus01DemoSamples: false,
    });

    expect(summary.totalGastosSocio).toBe(90);
    expect(summary.months[9].gastosSocio).toBe(90);
    expect(summary.months[9].utilidadNeta).toBe(610);
    expect(summary.months[7].gastosSocio).toBe(0);
    expect(summary.months[8].gastosSocio).toBe(0);
  });

  test('3. Aislamiento Multi-Tenant por unidad física y normalización de disco', () => {
    expect(normalizeAnnualBusNumber('BUS-8')).toBe('08');
    expect(normalizeAnnualBusNumber('01')).toBe('01');
    expect(normalizeAnnualBusNumber('TODOS')).toBe('');

    const summaryBus08 = buildAnnualAuditSummary({
      year: 2026,
      busId: 'BUS-08',
      records: [
        { date: '2026-11-01', production: 400, totalGastos: 100, tickets: 0, entregaAyudante: 250, entregaCompania: 50 },
      ],
      ownerExpenses: [
        {
          id: 'EXP-08',
          busId: 'BUS-08',
          expenseDate: '2026-11-02',
          category: 'LLANTAS',
          description: 'Llanta delantera Bus 08',
          totalAmount: 180,
          paymentMethod: 'TRANSFERENCIA',
          status: 'PAGADO',
        },
        {
          id: 'EXP-01',
          busId: 'BUS-01',
          expenseDate: '2026-11-02',
          category: 'LLANTAS',
          description: 'Llanta Bus 01 ajeno',
          totalAmount: 999,
          paymentMethod: 'TRANSFERENCIA',
          status: 'PAGADO',
        },
      ],
      allowBus01DemoSamples: false,
    });

    expect(summaryBus08.totalGastosSocio).toBe(180);
    expect(summaryBus08.totalUtilidadNeta).toBe(120);
  });

  test('4. Paridad matemática exacta entre buildAnnualAuditSummary y buildMonthlyAuditStatement', () => {
    const records = [
      {
        id: 'REC-1',
        date: '2026-11-05',
        production: 620.5,
        totalGastos: 180.25,
        tickets: 12,
        entregaAyudante: 348.25,
        entregaCompania: 80,
        trips: [],
        expenses: [],
      },
    ];
    const ownerExpenses = [
      {
        id: 'EXP-NOV-1',
        busId: 'BUS-01',
        expenseDate: '2026-11-10',
        category: 'PAGOS_COMPANIA',
        description: 'Póliza',
        totalAmount: 55,
        paidAmount: 55,
        pendingBalance: 0,
        paymentMethod: 'TRANSFERENCIA',
        status: 'PAGADO',
      },
      {
        id: 'EXP-NOV-RUTA',
        busId: 'BUS-01',
        expenseDate: '2026-11-11',
        category: 'FRENOS_RODAJE',
        description: 'Arreglo ayudante',
        totalAmount: 45,
        paidAmount: 45,
        pendingBalance: 0,
        paymentMethod: 'EFECTIVO',
        origenPago: 'AYUDANTE_RUTA',
        descontadoEnRuta: true,
        status: 'PAGADO',
      },
    ];

    const monthly = buildMonthlyAuditStatement({
      busId: 'BUS-01',
      monthStr: '2026-11',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      records,
      ownerExpenses,
      allowBus01DemoSamples: false,
    });

    const annual = buildAnnualAuditSummary({
      year: 2026,
      busId: 'BUS-01',
      records,
      ownerExpenses,
      allowBus01DemoSamples: false,
    });

    const nov = annual.months[10];
    expect(nov.produccionRuta).toBe(monthly.estadoResultados.ingresosBrutos);
    expect(nov.egresosRuta).toBe(monthly.estadoResultados.totalEgresosRuta);
    expect(nov.entregadoRuta).toBe(monthly.conciliacion.totalEntregado);
    expect(nov.gastosSocio).toBe(monthly.gastosSocio.totalGastosSocio);
    expect(nov.gastosSocio).toBe(monthly.estadoResultados.gastosDirectosSocio);
    expect(nov.utilidadNeta).toBe(monthly.estadoResultados.utilidadNetaFinal);
    expect(nov.utilidadNeta).toBe(monthly.conciliacion.flujoSocio.saldoNetoFinalConsolidado);
  });

  test('5. Estandarización USD con signo a la izquierda y blindaje arquitectónico en UI/API/PDF', () => {
    expect(formatUSD(-179)).toBe('-$179.00');
    expect(formatUSD(12334.75)).toBe('$12,334.75');

    const root = path.resolve(__dirname, '..');
    const modalSrc = fs.readFileSync(
      path.join(root, 'src/components/socio/OwnerAnnualReportModal.tsx'),
      'utf8'
    );
    const pdfSrc = fs.readFileSync(
      path.join(root, 'src/lib/generate-owner-annual-pdf.ts'),
      'utf8'
    );
    const routeSrc = fs.readFileSync(
      path.join(root, 'src/app/api/reports/route.ts'),
      'utf8'
    );

    expect(modalSrc).not.toContain('routeFallbackData');
    expect(modalSrc).not.toContain('12334.75');
    expect(modalSrc).toContain('type=annual');
    expect(modalSrc).toContain('[isOpen, selectedYear, busId, socioId]');
    expect(modalSrc).toContain('formatUSD(');

    expect(pdfSrc).toContain('formatUSD(');
    expect(pdfSrc).not.toContain('S/');

    expect(routeSrc).toContain("type === 'annual'");
    expect(routeSrc).toContain('resolveSocioAllowedBusVariants');
    expect(routeSrc).toContain('buildAnnualAuditSummary');
  });
});
