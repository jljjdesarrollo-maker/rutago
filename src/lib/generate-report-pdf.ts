/**
 * Generador de PDF: REPORTE DE CONTROL TRANSPORTE (A4)
 * Auditoria Operativa, Control de Flota y Deteccion de Anomalias
 * Paleta corporativa: Rojo Vinotinto #912D26, Gris Antracita #3A3A3A, Plata #D6D6D6, White
 *
 * Consume exactamente el mismo SSOT del backend (estadoResultadosIntegral /
 * buildMonthlyAuditStatement) para garantizar consistencia 1:1 en frecuencias,
 * % diesel sobre produccion, formato USD ($0,000.00) y trazabilidad diaria.
 */

import {
  buildMonthlyAuditStatement,
  DailyTimelineRow,
  formatReportGeneratedTimestamp,
  formatUSD,
  MonthlyAuditStatementPayload,
  MonthlyStatementRecordInput,
  REPORT_BUILD_VERSION,
  roundCurrency2,
} from './monthly-audit-statement';

const COLORS = {
  primary: [145, 45, 38] as const,     // #912D26
  dark: [58, 58, 58] as const,         // #3A3A3A
  plata: [214, 214, 214] as const,     // #D6D6D6
  white: [255, 255, 255] as const,
  lightRed: [248, 242, 241] as const,
  cardBorder: [232, 214, 212] as const,
  green: [34, 139, 34] as const,
  red: [185, 28, 28] as const,
  amber: [180, 120, 20] as const,
  amberBg: [254, 243, 199] as const,
  amberText: [146, 64, 14] as const,
  softGray: [248, 249, 250] as const,
  gridLine: [230, 233, 238] as const,
};

function formatDate(dateStr: string): string {
  if (!dateStr) return '-';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function formatMoney(val: number): string {
  return formatUSD(val);
}

function formatPct(val: number): string {
  return `${(val * 100).toFixed(1)}%`;
}

function formatCompactAlertTag(row: DailyTimelineRow): string {
  if (!row.tieneRegistro) return 'SIN CAJA';
  const tags = row.alertas || [];
  if (tags.length === 0 || (tags.length === 1 && tags[0] === 'OK')) return 'OK';
  const compact = tags.map((t) => {
    if (t === 'KM ATÍPICO') return 'KM ATIP';
    if (t === 'SIN ENT. CÍA') return 'SIN CIA';
    if (t === 'GASTO ALTO') return 'GASTO>70%';
    return t;
  });
  return compact.join(' / ');
}

export interface DailySummary {
  date: string;
  records: any[];
  count: number;
  totalProduction: number;
  totalGastos: number;
  totalKm: number;
  totalEntregaCompania: number;
  totalEntregaAyudante: number;
  totalTickets: number;
  totalCajaComun: number;
  totalSobrante: number;
  totalEgresosRuta?: number;
  frecProgramadas?: number;
  frecRealizadas?: number;
  frecNoRealizadas?: number;
  frecIngresoEspecial?: number;
}

export interface MotivoPerdida {
  motivo: string;
  count: number;
}

export interface ReportData {
  type: string;
  startDate: string;
  endDate: string;
  busId?: string;
  dailySummaries: DailySummary[];
  estadoResultadosIntegral?: MonthlyAuditStatementPayload;
  anomaliasControl?: MonthlyAuditStatementPayload['anomaliasControl'];
  totals: {
    production: number;
    gastos: number;
    km: number;
    entregaCompania: number;
    entregaAyudante: number;
    tickets: number;
    cajaComun: number;
    sobrante: number;
    recordCount: number;
    daysWorked: number;
    daysInPeriod?: number;
    expectedRecords?: number;
    foundRecords?: number;
    missingDates?: string[];
    dieselGasto?: number;
    pctDiesel?: number;
    ingresoPorKm?: number;
    kmPorDolarDiesel?: number;
    totalEntregado?: number;
    saldoALiquidar?: number;
    cuadreDelta?: number;
    cuadra?: boolean;
    frecProgramadas?: number;
    frecRealizadas?: number;
    frecNoRealizadas?: number;
    frecIngresoEspecial?: number;
    motivosPerdida?: MotivoPerdida[];
    asistencia?: number;
    cumplimiento?: number;
    ingresoPorFrecuencia?: number;
    ingresoPorDia?: number;
    utilidadNeta?: number;
    anomaliasControl?: MonthlyAuditStatementPayload['anomaliasControl'];
  };
  conductorNames?: string[];
}

function getReportTitle(data: ReportData): string {
  const unitTag = data.busId && data.busId !== 'TODOS' ? ` | Unidad: ${data.busId}` : '';
  switch (data.type) {
    case 'diario':
      return `Cierre de Caja - ${formatDate(data.startDate)}${unitTag}`;
    case 'semanal':
      return `Reporte Semanal - ${formatDate(data.startDate)} al ${formatDate(data.endDate)}${unitTag}`;
    case 'mensual':
      return `Reporte Mensual - ${formatDate(data.startDate)} al ${formatDate(data.endDate)}${unitTag}`;
    case 'conductor':
      return `Reporte por Ayudante - ${formatDate(data.startDate)} al ${formatDate(data.endDate)}${unitTag}`;
    case 'rango':
      return `Reporte por Rango - ${formatDate(data.startDate)} al ${formatDate(data.endDate)}${unitTag}`;
    default:
      return `Reporte de Control${unitTag}`;
  }
}

function resolveStatementSSOT(data: ReportData): MonthlyAuditStatementPayload {
  if (data.estadoResultadosIntegral) {
    return data.estadoResultadosIntegral;
  }

  const rawRecords = (data.dailySummaries || []).flatMap((d) => d.records || []);
  const recordsInput: MonthlyStatementRecordInput[] =
    rawRecords.length > 0
      ? rawRecords
      : (data.dailySummaries || []).map((d) => {
          const realN = d.frecRealizadas ?? 0;
          const nrN = d.frecNoRealizadas ?? 0;
          const espN = d.frecIngresoEspecial ?? 0;
          const trips: NonNullable<MonthlyStatementRecordInput['trips']> = [];
          for (let i = 0; i < realN; i++) trips.push({ tipo: 'frecuencia', income: 1 });
          for (let i = 0; i < nrN; i++) trips.push({ tipo: 'no_realizada', income: 0 });
          for (let i = 0; i < espN; i++) trips.push({ tipo: 'ingreso_especial', income: 1 });
          return {
            id: `summary-${d.date}`,
            date: d.date,
            km: String(d.totalKm || 0),
            production: d.totalProduction,
            totalGastos: d.totalGastos,
            tickets: d.totalTickets,
            cajaComun: d.totalCajaComun,
            sobrante: d.totalSobrante,
            entregaCompania: d.totalEntregaCompania,
            entregaAyudante: d.totalEntregaAyudante,
            trips,
            expenses: [],
          };
        });

  const startDate = data.startDate || data.dailySummaries[0]?.date || '';
  const endDate =
    data.endDate || data.dailySummaries[data.dailySummaries.length - 1]?.date || startDate;
  const monthStr = startDate ? startDate.slice(0, 7) : new Date().toISOString().slice(0, 7);

  return buildMonthlyAuditStatement({
    busId: data.busId || 'BUS-01',
    monthStr,
    startDate,
    endDate,
    records: recordsInput,
    ownerExpenses: [],
  });
}

export async function buildReportPDFDocument(
  data: ReportData,
  jsPDFOverride?: typeof import('jspdf').jsPDF
) {
  const jsPDF = jsPDFOverride ?? (await import('jspdf')).jsPDF;

  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const w = 210;
  const ml = 12;
  const mr = 12;
  const cw = w - ml - mr; // 186mm
  const pageH = doc.internal.pageSize.getHeight(); // 297mm
  const footerMargin = 16;
  const minY = 14;
  let y = 0;

  // ==================== HELPERS ====================

  const fitTextToWidth = (str: string, maxWidthMm: number): string => {
    if (!str) return '';
    if (doc.getTextWidth(str) <= maxWidthMm) return str;
    let cut = str.length;
    while (cut > 1 && doc.getTextWidth(`${str.slice(0, cut)}...`) > maxWidthMm) {
      cut -= 1;
    }
    return `${str.slice(0, Math.max(1, cut))}...`;
  };

  const addText = (
    text: string,
    x: number,
    yy: number,
    opts: {
      size?: number;
      color?: readonly [number, number, number];
      bold?: boolean;
      align?: 'left' | 'center' | 'right';
      maxWidth?: number;
    } = {}
  ) => {
    const { size = 10, color = COLORS.dark, bold = false, align = 'left', maxWidth } = opts;
    doc.setFontSize(size);
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setTextColor(color[0], color[1], color[2]);
    const lines = maxWidth ? (doc.splitTextToSize(text, maxWidth) as string[]) : [text];
    const lineStep = size * 0.36;
    lines.forEach((line: string, i: number) => {
      doc.text(line, x, yy + i * lineStep, { align });
    });
    return lines.length * lineStep;
  };

  const addLine = (x1: number, x2: number, yy: number, color?: readonly [number, number, number]) => {
    const c = color || COLORS.plata;
    doc.setDrawColor(c[0], c[1], c[2]);
    doc.setLineWidth(0.3);
    doc.line(x1, yy, x2, yy);
  };

  const ensureSpace = (neededH: number) => {
    if (y + neededH > pageH - footerMargin) {
      doc.addPage();
      y = minY;
    }
  };

  // Card dimensions estrictas para que cada etiqueta y monto quepa dentro de su propia tarjeta
  const cardH = 15.5;
  const gap = 3;

  const drawCard = (
    cx: number,
    cy: number,
    cardWidth: number,
    label: string,
    value: string,
    valueColor: readonly [number, number, number]
  ) => {
    const padX = 2.6;
    const innerW = cardWidth - padX * 2;

    doc.setFillColor(...COLORS.lightRed);
    doc.setDrawColor(...COLORS.cardBorder);
    doc.setLineWidth(0.25);
    doc.roundedRect(cx, cy, cardWidth, cardH, 1.8, 1.8, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.0);
    doc.setTextColor(...COLORS.dark);
    doc.text(fitTextToWidth(label, innerW), cx + padX, cy + 4.4);

    doc.setFont('helvetica', 'bold');
    let valSize = cardWidth >= 55 ? 10.0 : 9.0;
    doc.setFontSize(valSize);
    while (valSize > 6.6 && doc.getTextWidth(value) > innerW) {
      valSize -= 0.35;
      doc.setFontSize(valSize);
    }
    doc.setTextColor(valueColor[0], valueColor[1], valueColor[2]);
    doc.text(fitTextToWidth(value, innerW), cx + padX, cy + 11.4);
  };

  const drawBlockTitle = (title: string) => {
    ensureSpace(22);
    addText(title, ml, y, { size: 7.8, color: COLORS.primary, bold: true });
    y += 1.4;
    addLine(ml, w - mr, y);
    y += 2.6;
  };

  const drawCardRow = (
    cards: { label: string; value: string; color: readonly [number, number, number] }[],
    cols: number
  ) => {
    ensureSpace(cardH + gap);
    const cardW = (cw - gap * (cols - 1)) / cols;
    cards.forEach((card, i) => {
      const cx = ml + i * (cardW + gap);
      drawCard(cx, y, cardW, card.label, card.value, card.color);
    });
    y += cardH + gap;
  };

  const pctColor = (pct: number): readonly [number, number, number] => {
    if (pct >= 0.8) return COLORS.green;
    if (pct >= 0.6) return COLORS.amber;
    return COLORS.red;
  };

  // ==================== HEADER ====================
  doc.setFillColor(...COLORS.primary);
  doc.rect(0, 0, w, 23, 'F');
  addText('REPORTE DE CONTROL TRANSPORTE', ml + cw / 2, 9.2, {
    size: 14.5,
    color: COLORS.white,
    bold: true,
    align: 'center',
  });
  addText('AUDITORIA OPERATIVA, CONTROL DE FLOTA Y DETECCION DE ANOMALIAS', ml + cw / 2, 16.0, {
    size: 8.2,
    color: COLORS.white,
    align: 'center',
  });
  y = 23;

  doc.setFillColor(...COLORS.dark);
  doc.rect(0, y, w, 8.5, 'F');
  addText(getReportTitle(data), ml + cw / 2, y + 5.7, {
    size: 8.3,
    color: COLORS.white,
    bold: true,
    align: 'center',
  });
  y = 36;

  // ==================== SSOT PRE-COMPUTED VALUES ====================
  const stmt = resolveStatementSSOT(data);
  const ao = stmt.auditoriaOperativa;
  const er = stmt.estadoResultados;
  const conc = stmt.conciliacion;
  const anom = data.anomaliasControl || data.totals.anomaliasControl || stmt.anomaliasControl;
  const t = data.totals;

  const hasBackendStatement = Boolean(data.estadoResultadosIntegral);

  const totalIngresos = hasBackendStatement ? er.ingresosBrutos : t.production;
  const efectivoRuta = hasBackendStatement
    ? er.efectivoRuta
    : roundCurrency2(t.production - t.cajaComun - t.sobrante);
  const totalCajaComun = hasBackendStatement ? er.cajaComun : t.cajaComun;
  const totalSobrante = hasBackendStatement ? er.sobrante : t.sobrante;
  const totalGastos = hasBackendStatement ? er.totalGastosCarretera : t.gastos;
  const totalTickets = hasBackendStatement ? er.totalTickets : t.tickets;
  const totalEgresos = hasBackendStatement ? er.totalEgresosRuta : roundCurrency2(t.gastos + t.tickets);
  const totalEntCia = hasBackendStatement ? er.entregaCompania : t.entregaCompania;
  const totalEntAyu = hasBackendStatement ? er.entregaEfectivoAyudante : t.entregaAyudante;
  const totalEntregado = hasBackendStatement ? conc.totalEntregado : roundCurrency2(totalEntCia + totalEntAyu);
  const saldoALiquidar = hasBackendStatement
    ? conc.saldoCalculadoRuta
    : roundCurrency2(totalIngresos - totalEgresos);
  const delta = hasBackendStatement ? conc.delta : roundCurrency2(totalEntregado - saldoALiquidar);
  const cuadra = Math.abs(delta) < 0.01;
  const utilidadRuta = saldoALiquidar;

  const expectedRecords = hasBackendStatement
    ? ao.diasEsperados
    : (t.expectedRecords ?? t.daysInPeriod ?? t.daysWorked);
  const foundRecords = hasBackendStatement ? ao.diasRegistrados : (t.foundRecords ?? t.daysWorked);
  const missingDates = hasBackendStatement ? ao.missingDates : (t.missingDates || []);

  const frecProg = hasBackendStatement ? ao.frecuenciasProgramadas : (t.frecProgramadas ?? 0);
  const frecReal = hasBackendStatement ? ao.frecuenciasRealizadas : (t.frecRealizadas ?? 0);
  const frecNoReal = hasBackendStatement ? ao.frecuenciasNoRealizadas : (t.frecNoRealizadas ?? 0);
  const frecEsp = hasBackendStatement ? ao.ingresosEspeciales : (t.frecIngresoEspecial ?? 0);
  const cumplimiento = hasBackendStatement
    ? ao.cumplimientoPct / 100
    : (t.cumplimiento ?? (frecProg > 0 ? frecReal / frecProg : 0));

  const totalKm = hasBackendStatement ? ao.kilometrosRecorridos : t.km;
  const dieselGasto = hasBackendStatement ? er.gastosDiesel : (t.dieselGasto || 0);
  const pctDiesel = hasBackendStatement
    ? er.pctDiesel
    : (totalIngresos > 0 && dieselGasto ? (dieselGasto / totalIngresos) * 100 : (t.pctDiesel ?? 0));
  const ingPorFrec = hasBackendStatement
    ? ao.ingresoPorFrecuencia
    : (t.ingresoPorFrecuencia ?? (frecReal > 0 ? totalIngresos / frecReal : 0));
  const ingPorDia = hasBackendStatement
    ? ao.ingresoPorDiaLaborado
    : (t.ingresoPorDia ?? (foundRecords > 0 ? totalIngresos / foundRecords : 0));
  const ingPorKm = hasBackendStatement
    ? ao.ingresoPorKm
    : (t.ingresoPorKm ?? (totalKm > 0 ? totalIngresos / totalKm : 0));
  const kmPorDolarDiesel = hasBackendStatement
    ? ao.kmPorDolarDiesel
    : (t.kmPorDolarDiesel ?? (dieselGasto > 0 ? totalKm / dieselGasto : 0));

  const motivosPerdida = t.motivosPerdida || [];

  // ==================== 1. OPERATIVO ====================
  drawBlockTitle('1. OPERATIVO - Auditoria y Cumplimiento (SSOT)');
  const auditStatusLabel =
    foundRecords >= expectedRecords
      ? `Completo (${foundRecords}/${expectedRecords})`
      : `Faltan ${expectedRecords - foundRecords} (${foundRecords}/${expectedRecords})`;
  const auditColor =
    foundRecords >= expectedRecords
      ? COLORS.green
      : foundRecords > 0
        ? COLORS.amber
        : COLORS.red;

  drawCardRow(
    [
      { label: 'Dias Esperados', value: `${expectedRecords}`, color: COLORS.dark },
      { label: 'Dias Registrados', value: `${foundRecords}`, color: auditColor },
      { label: 'Cobertura Caja', value: auditStatusLabel, color: auditColor },
      { label: 'Frec. Programadas', value: `${frecProg}`, color: COLORS.dark },
    ],
    4
  );

  drawCardRow(
    [
      { label: 'Frec. Realizadas', value: `${frecReal}`, color: COLORS.green },
      {
        label: 'No Realizadas',
        value: `${frecNoReal}`,
        color: frecNoReal > 0 ? COLORS.red : COLORS.dark,
      },
      { label: 'Ing. Especiales', value: `${frecEsp}`, color: COLORS.amber },
      { label: 'Cumplimiento', value: formatPct(cumplimiento), color: pctColor(cumplimiento) },
    ],
    4
  );

  if (missingDates.length > 0) {
    const missingFmt = missingDates.map((d) => formatDate(d)).join(', ');
    const msg = `* Atencion: ${missingDates.length} fecha(s) sin registro de caja: ${missingFmt}`;
    ensureSpace(8);
    const usedH = addText(msg, ml, y + 0.5, {
      size: 6.7,
      color: COLORS.red,
      bold: true,
      maxWidth: cw,
    });
    y += usedH + 2;
  }

  if (motivosPerdida.length > 0) {
    const totalNoReal = motivosPerdida.reduce((s, m) => s + m.count, 0);
    ensureSpace(8);
    addText(`Motivos de perdida (${totalNoReal} frecuencias):`, ml, y + 0.5, {
      size: 6.7,
      color: COLORS.red,
      bold: true,
    });
    y += 3.8;
    motivosPerdida.forEach((m) => {
      ensureSpace(4);
      const pctMotivo = totalNoReal > 0 ? ((m.count / totalNoReal) * 100).toFixed(0) : '0';
      const usedH = addText(`- ${m.motivo}: ${m.count} (${pctMotivo}%)`, ml + 4, y, {
        size: 6.3,
        color: COLORS.dark,
        maxWidth: cw - 4,
      });
      y += usedH + 0.8;
    });
    y += 1.2;
  }

  // ==================== 2. INGRESOS ====================
  drawBlockTitle('2. RESULTADO FINANCIERO - Ingresos Brutos (USD)');
  const ingCards: { label: string; value: string; color: readonly [number, number, number] }[] = [
    { label: 'Total Ingresos', value: formatMoney(totalIngresos), color: COLORS.primary },
    { label: 'Efectivo Ruta', value: formatMoney(efectivoRuta), color: COLORS.dark },
    { label: 'Caja Comun', value: formatMoney(totalCajaComun), color: COLORS.dark },
  ];
  if (totalSobrante !== 0) {
    ingCards.push({ label: 'Sobrante / Ajuste', value: formatMoney(totalSobrante), color: COLORS.green });
  }
  drawCardRow(ingCards, ingCards.length);

  // ==================== 3. EGRESOS ====================
  drawBlockTitle('3. EGRESOS DE CARRETERA - Costos Operativos (USD)');
  drawCardRow(
    [
      { label: 'Total Egresos', value: formatMoney(totalEgresos), color: COLORS.dark },
      { label: 'Total Gastos', value: formatMoney(totalGastos), color: COLORS.dark },
      { label: 'Total Tickets', value: formatMoney(totalTickets), color: COLORS.dark },
    ],
    3
  );

  // ==================== 4. ENTREGAS ====================
  drawBlockTitle('4. ENTREGAS - Distribucion de Liquidacion (USD)');
  drawCardRow(
    [
      { label: 'Ent. Compania', value: formatMoney(totalEntCia), color: COLORS.primary },
      { label: 'Ent. Ayudante', value: formatMoney(totalEntAyu), color: COLORS.primary },
      { label: 'Total Entregado', value: formatMoney(totalEntregado), color: COLORS.primary },
    ],
    3
  );

  // ==================== 5. INDICADORES ====================
  drawBlockTitle('5. INDICADORES - Eficiencia y Rendimiento de Flota');
  const gastoPct = totalIngresos > 0 ? totalEgresos / totalIngresos : 0;
  drawCardRow(
    [
      {
        label: 'Saldo Neto Ruta',
        value: formatMoney(utilidadRuta),
        color: utilidadRuta >= 0 ? COLORS.green : COLORS.red,
      },
      { label: 'Ingreso / Frecuencia', value: formatMoney(ingPorFrec), color: COLORS.dark },
      { label: 'Ingreso / Dia Lab.', value: formatMoney(ingPorDia), color: COLORS.dark },
      {
        label: 'Egresos / Ingreso',
        value: formatPct(gastoPct),
        color: gastoPct <= 0.5 ? COLORS.green : gastoPct <= 0.7 ? COLORS.amber : COLORS.red,
      },
    ],
    4
  );

  const dieselCardColor =
    pctDiesel <= 35 ? COLORS.green : pctDiesel <= 42 ? COLORS.amber : COLORS.red;
  drawCardRow(
    [
      {
        label: 'Ingreso / Km',
        value: `${formatMoney(ingPorKm)}/km`,
        color: ingPorKm >= 1.0 ? COLORS.green : COLORS.dark,
      },
      { label: '% Diesel s/ Prod.', value: `${pctDiesel.toFixed(1)}%`, color: dieselCardColor },
      { label: 'Gasto Diesel', value: formatMoney(dieselGasto), color: COLORS.dark },
      { label: 'Km Recorridos', value: `${Math.round(totalKm).toLocaleString('en-US')} km`, color: COLORS.dark },
    ],
    4
  );

  // ==================== 6. VALIDACION ====================
  drawBlockTitle('6. VALIDACION - Cuadre de Caja y Conciliacion');
  ensureSpace(15);
  addText(
    `(Produccion ${formatMoney(totalIngresos)}) - (Gastos ${formatMoney(totalGastos)} + Tickets ${formatMoney(totalTickets)}) = Saldo a Liquidar: ${formatMoney(saldoALiquidar)}`,
    ml,
    y,
    { size: 6.5, color: COLORS.dark, maxWidth: cw }
  );
  y += 3.6;
  addText(
    `Ent. Ayudante (${formatMoney(totalEntAyu)}) + Ent. Compania (${formatMoney(totalEntCia)}) = Total Entregado: ${formatMoney(totalEntregado)}`,
    ml,
    y,
    { size: 6.5, color: COLORS.dark, maxWidth: cw }
  );
  y += 4.0;

  if (cuadra) {
    addText(
      `[OK] CUADRE EXACTO (Delta: ${formatMoney(0)}) - Total entregado coincide con saldo a liquidar`,
      ml,
      y,
      { size: 7.1, color: COLORS.green, bold: true }
    );
  } else if (delta > 0) {
    addText(
      `[+] SOBRANTE DE CAJA: +${formatMoney(delta)} - Se entrego mas dinero del calculado`,
      ml,
      y,
      { size: 7.1, color: COLORS.green, bold: true }
    );
  } else {
    addText(
      `[!] FALTANTE / DESCUADRE: -${formatMoney(Math.abs(delta))} - Falta dinero por entregar`,
      ml,
      y,
      { size: 7.1, color: COLORS.red, bold: true }
    );
  }
  y += 6.5;

  // ==================== 7. ALERTAS Y ANOMALIAS DETECTADAS ====================
  drawBlockTitle('7. ALERTAS Y ANOMALIAS DETECTADAS');

  const hasAlerts = anom.totalAlertas > 0;
  ensureSpace(11);
  if (hasAlerts) {
    doc.setFillColor(...COLORS.amberBg);
  } else {
    doc.setFillColor(236, 253, 245);
  }
  doc.roundedRect(ml, y - 1, cw, 7.2, 1.5, 1.5, 'F');
  addText(
    hasAlerts
      ? `[!] ${anom.totalAlertas} HALLAZGO(S) DETECTADO(S) PARA REVISION ANTES DEL CIERRE`
      : '[OK] SIN ANOMALIAS CRITICAS DETECTADAS EN EL PERIODO',
    ml + 3,
    y + 3.6,
    {
      size: 7.0,
      color: hasAlerts ? COLORS.amberText : COLORS.green,
      bold: true,
    }
  );
  addText(
    `Rend. Diesel: ${kmPorDolarDiesel.toFixed(2)} km/$ | Prom. Km/Dia: ${anom.promedioKmDiario} km`,
    w - mr - 3,
    y + 3.6,
    {
      size: 6.6,
      color: COLORS.dark,
      bold: true,
      align: 'right',
    }
  );
  y += 8.6;

  const drawAnomalyRow = (label: string, detail: string, isAlert: boolean) => {
    doc.setFontSize(6.5);
    doc.setFont('helvetica', 'normal');
    const detailLines = doc.splitTextToSize(detail, cw - 48) as string[];
    const rowH = Math.max(5.2, detailLines.length * 3.0 + 2.0);
    ensureSpace(rowH + 1);

    if (isAlert) {
      doc.setFillColor(255, 251, 235);
    } else {
      doc.setFillColor(...COLORS.softGray);
    }
    doc.roundedRect(ml, y - 2, cw, rowH, 1, 1, 'F');
    addText(label, ml + 2.5, y + 1.4, {
      size: 6.4,
      color: isAlert ? COLORS.red : COLORS.green,
      bold: true,
    });
    detailLines.forEach((line, idx) => {
      addText(line, ml + 46, y + 1.4 + idx * 3.0, {
        size: 6.3,
        color: COLORS.dark,
      });
    });
    y += rowH + 1.0;
  };

  // 7.1 Dias faltantes
  const faltantesTexto =
    anom.diasFaltantes.length > 0
      ? anom.diasFaltantes.map((d) => `${formatDate(d)} sin registro de caja`).join('; ')
      : 'Cobertura completa: todas las fechas del rango cuentan con cierre de caja.';
  drawAnomalyRow('1. Dias Faltantes:', faltantesTexto, anom.diasFaltantes.length > 0);

  // 7.2 Odometro / Kilometraje y Frecuencias = 0
  const odomParts: string[] = [];
  if (anom.kmCeroDias.length > 0) {
    odomParts.push(
      `Km = 0 con prod. > $0: ${anom.kmCeroDias
        .map((d) => `${formatDate(d.fecha)} (${formatMoney(d.produccionBruta)}, 0 km)`)
        .join(', ')}`
    );
  }
  if (anom.kmAtipicosDias.length > 0) {
    odomParts.push(
      `Km atipico (prom. ${anom.promedioKmDiario} km/dia): ${anom.kmAtipicosDias
        .map((d) => `${formatDate(d.fecha)} (${Math.round(d.kmRecorridos)} km - ${d.tipoDesviacion})`)
        .join(', ')}`
    );
  }
  if (anom.frecCeroDias && anom.frecCeroDias.length > 0) {
    odomParts.push(
      `Frecuencias = 0 con prod./km > 0: ${anom.frecCeroDias
        .map((d) => `${formatDate(d.fecha)} (${formatMoney(d.produccionBruta)}, ${Math.round(d.kmRecorridos)} km)`)
        .join(', ')}`
    );
  }
  const odomTexto =
    odomParts.length > 0
      ? odomParts.join(' | ')
      : `Sin anomalias de odometro ni frecuencias (prom. ${anom.promedioKmDiario} km/dia).`;
  drawAnomalyRow(
    '2. Odometro / Frec.:',
    odomTexto,
    anom.kmCeroDias.length > 0 ||
      anom.kmAtipicosDias.length > 0 ||
      (anom.frecCeroDias?.length || 0) > 0
  );

  // 7.3 Gasto de ruta > 70% de produccion & rendimiento diesel
  const dieselTexto =
    anom.gastoAltoDias.length > 0
      ? `Rend. ${kmPorDolarDiesel.toFixed(2)} km/$ Diesel. Gasto ruta > 70% prod.: ${anom.gastoAltoDias
          .map((d) => `${formatDate(d.fecha)} (${d.pctEgresos.toFixed(1)}% - ${formatMoney(d.egresosRuta)})`)
          .join(', ')}`
      : `Rend. ${kmPorDolarDiesel.toFixed(2)} km/$ Diesel (${pctDiesel.toFixed(1)}% s/ prod.). Sin dias > 70% de produccion.`;
  drawAnomalyRow('3. Gasto Ruta / Diesel:', dieselTexto, anom.gastoAltoDias.length > 0);

  // 7.4 Ent. Compania = $0.00
  const entCiaTexto =
    anom.sinEntregaCompaniaDias.length > 0
      ? `Ent. Compania $0.00 en: ${anom.sinEntregaCompaniaDias
          .map((d) => `${formatDate(d.fecha)} (Prod: ${formatMoney(d.produccionBruta)}, CC: ${formatMoney(d.cajaComun)})`)
          .join(', ')}. Validar cruce boleteria/caja comun.`
      : 'Todas las jornadas con produccion registran entrega o conciliacion normal.';
  drawAnomalyRow('4. Ent. Compania $0:', entCiaTexto, anom.sinEntregaCompaniaDias.length > 0);

  y += 2;

  // ==================== 8. TABLA DIARIA DE AUDITORIA (10 COLUMNAS FIJAS) ====================
  ensureSpace(24);
  addText('8. TABLA DIARIA DE AUDITORIA OPERATIVA', ml, y, {
    size: 8.8,
    color: COLORS.primary,
    bold: true,
  });
  y += 1.4;
  addLine(ml, w - mr, y);
  y += 2.6;

  // 10 columnas fijas que suman exactamente 186mm en TODAS las filas y paginas:
  // Fecha | Frec. | Prod. Bruta | Egresos Ruta | Ent. Cia | Ent. Ayudante | Total Ent. | Km | Ingreso/Km | Alerta
  const colWidths = [18, 10, 20, 20, 18, 20, 19, 12, 17, 32]; // sum = 186
  const colLabels = [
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
  const colAlign: ('left' | 'center' | 'right')[] = [
    'left',
    'center',
    'right',
    'right',
    'right',
    'right',
    'right',
    'right',
    'right',
    'left',
  ];

  const colEdges: number[] = [];
  let edgeAcc = ml;
  for (let i = 0; i < colWidths.length - 1; i++) {
    edgeAcc += colWidths[i];
    colEdges.push(edgeAcc);
  }

  const drawVerticalColDividers = (rowTop: number, rowH: number) => {
    doc.setDrawColor(...COLORS.gridLine);
    doc.setLineWidth(0.1);
    colEdges.forEach((ex) => {
      doc.line(ex, rowTop, ex, rowTop + rowH);
    });
  };

  const drawTableHeader = () => {
    const rowH = 6.4;
    const rowTop = y - 3;
    doc.setFillColor(...COLORS.dark);
    doc.rect(ml, rowTop, cw, rowH, 'F');
    let rx = ml;
    colLabels.forEach((label, i) => {
      const align = colAlign[i];
      const xPos =
        align === 'right'
          ? rx + colWidths[i] - 1.5
          : align === 'center'
            ? rx + colWidths[i] / 2
            : rx + 1.5;
      addText(label, xPos, y + 1.2, {
        size: 5.9,
        color: COLORS.white,
        bold: true,
        align,
      });
      rx += colWidths[i];
    });
    y += rowH;
  };

  drawTableHeader();

  const timelineRows: DailyTimelineRow[] = stmt.anexoDiario;
  const fixedRowH = 5.4;

  timelineRows.forEach((row, idx) => {
    // Atomic row check (equivale a CSS break-inside: avoid en cada <tr>)
    if (y + fixedRowH > pageH - footerMargin) {
      doc.addPage();
      y = minY;
      drawTableHeader();
    }

    const rowTop = y - 3;

    if (!row.tieneRegistro) {
      doc.setFillColor(...COLORS.amberBg);
      doc.rect(ml, rowTop, cw, fixedRowH, 'F');
      addText(formatDate(row.fecha), ml + 1.5, y + 0.9, {
        size: 6.0,
        color: COLORS.amberText,
        bold: true,
      });
      const midStart = ml + colWidths[0];
      const midWidth = cw - colWidths[0] - colWidths[9];
      addText('SIN REGISTRO DE CAJA / PENDIENTE DE AUDITORIA', midStart + midWidth / 2, y + 0.9, {
        size: 5.9,
        color: COLORS.amberText,
        bold: true,
        align: 'center',
      });
      addText('SIN CAJA', ml + cw - colWidths[9] + 1.5, y + 0.9, {
        size: 5.8,
        color: COLORS.red,
        bold: true,
      });
      doc.setDrawColor(...COLORS.gridLine);
      doc.setLineWidth(0.15);
      doc.line(ml, rowTop + fixedRowH, ml + cw, rowTop + fixedRowH);
      y += fixedRowH;
      return;
    }

    if (idx % 2 === 0) {
      doc.setFillColor(...COLORS.lightRed);
      doc.rect(ml, rowTop, cw, fixedRowH, 'F');
    }

    const compactAlert = formatCompactAlertTag(row);
    const isFrecCero = row.produccionBruta > 0 && row.frecRealizadas === 0;
    const rowValues = [
      formatDate(row.fecha),
      isFrecCero ? '0 (!)' : `${row.frecRealizadas}`,
      formatMoney(row.produccionBruta),
      formatMoney(row.egresosRuta),
      formatMoney(row.entregaCompania),
      formatMoney(row.entregaAyudante),
      formatMoney(row.totalEntregado),
      `${Math.round(row.kmRecorridos)}`,
      formatMoney(row.ingresoPorKm),
    ];

    let rx = ml;
    rowValues.forEach((val, i) => {
      const align = colAlign[i];
      const xPos =
        align === 'right'
          ? rx + colWidths[i] - 1.5
          : align === 'center'
            ? rx + colWidths[i] / 2
            : rx + 1.5;
      addText(val, xPos, y + 0.9, {
        size: 5.9,
        color: i === 1 && isFrecCero ? COLORS.red : COLORS.dark,
        bold: i === 1 && isFrecCero,
        align,
      });
      rx += colWidths[i];
    });

    const isOk = compactAlert === 'OK';
    const isCritical =
      compactAlert.includes('GASTO') ||
      compactAlert.includes('KM = 0') ||
      compactAlert.includes('FREC = 0') ||
      compactAlert.includes('SIN CAJA');
    const estadoColor = isOk ? COLORS.green : isCritical ? COLORS.red : COLORS.amberText;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.5);
    doc.setTextColor(estadoColor[0], estadoColor[1], estadoColor[2]);
    doc.text(fitTextToWidth(compactAlert, colWidths[9] - 2.5), rx + 1.3, y + 0.9);

    drawVerticalColDividers(rowTop, fixedRowH);
    doc.setDrawColor(...COLORS.gridLine);
    doc.setLineWidth(0.15);
    doc.line(ml, rowTop + fixedRowH, ml + cw, rowTop + fixedRowH);
    y += fixedRowH;
  });

  // TOTALES row (atomic, mismas 10 columnas fijas)
  if (y + 8 > pageH - footerMargin) {
    doc.addPage();
    y = minY;
    drawTableHeader();
  }
  const totalTop = y - 2.8;
  doc.setFillColor(...COLORS.primary);
  doc.rect(ml, totalTop, cw, 6.4, 'F');
  const totalValues = [
    'TOTAL',
    `${frecReal}`,
    formatMoney(totalIngresos),
    formatMoney(totalEgresos),
    formatMoney(totalEntCia),
    formatMoney(totalEntAyu),
    formatMoney(totalEntregado),
    `${Math.round(totalKm)}`,
    formatMoney(ingPorKm),
    anom.totalAlertas > 0 ? `${anom.totalAlertas} ALERTA(S)` : 'OK',
  ];
  let totalTx = ml;
  totalValues.forEach((val, i) => {
    const align = colAlign[i];
    const xPos =
      align === 'right'
        ? totalTx + colWidths[i] - 1.5
        : align === 'center'
          ? totalTx + colWidths[i] / 2
          : totalTx + 1.5;
    addText(val, xPos, y + 1.4, {
      size: 5.9,
      color: COLORS.white,
      bold: true,
      align,
    });
    totalTx += colWidths[i];
  });
  y += 9;

  // ==================== 9. DETALLE DE FRECUENCIAS (diario) ====================
  if (data.type === 'diario' && data.dailySummaries.length > 0) {
    const daySummary = data.dailySummaries[0];
    ensureSpace(22);

    addText('9. DETALLE DE FRECUENCIAS', ml, y, { size: 9, color: COLORS.primary, bold: true });
    y += 1.5;
    addLine(ml, w - mr, y);
    y += 3;

    daySummary.records.forEach((record) => {
      if (record.trips && record.trips.length > 0) {
        ensureSpace(14);
        addText(
          `Registro - ${formatDate(record.date)}${record.conductor ? ` | Cond: ${record.conductor}` : ''}`,
          ml,
          y,
          { size: 8, color: COLORS.dark, bold: true }
        );
        y += 5;

        const tripCols = [12, 60, 18, 32, 32, 32]; // sum = 186
        const tripHeaders = ['#', 'Ruta (Origen -> Dest)', 'Hora', 'Efectivo', 'Caja Com.', 'Total Vuelta'];
        const tripAligns: ('left' | 'left' | 'center' | 'right' | 'right' | 'right')[] = [
          'left',
          'left',
          'center',
          'right',
          'right',
          'right',
        ];

        const drawTripHeader = () => {
          doc.setFillColor(...COLORS.dark);
          doc.rect(ml, y - 3, cw, 6, 'F');
          let ttx = ml;
          tripCols.forEach((cwi, i) => {
            addText(tripHeaders[i], ttx + 2, y + 0.5, { size: 7, color: COLORS.white, bold: true });
            ttx += cwi;
          });
          y += 7;
        };

        drawTripHeader();

        record.trips.forEach((trip: any, ti: number) => {
          if (y + 6 > pageH - footerMargin) {
            doc.addPage();
            y = minY;
            drawTripHeader();
          }
          const isNoReal = trip.tipo === 'no_realizada';
          const isEspecial = trip.tipo === 'ingreso_especial';
          let ttx = ml;
          const tripLabel = isNoReal
            ? `${ti + 1} (NR)`
            : isEspecial
              ? `${ti + 1} (IE)`
              : `${ti + 1}`;
          const efVal = trip.efectivoReal ?? trip.income - (trip.cajaComunMonto || 0);
          const ccVal = trip.cajaComunMonto || 0;
          const totVal = isNoReal ? 0 : trip.income || efVal + ccVal;

          [
            tripLabel,
            isNoReal && !isEspecial
              ? `NR: ${trip.motivo || 'No operada'}`
              : `${trip.routeFrom || '-'} -> ${trip.routeTo || '-'}`,
            trip.time || '-',
            formatMoney(efVal),
            formatMoney(ccVal),
            formatMoney(totVal),
          ].forEach((val, i) => {
            const xPos =
              tripAligns[i] === 'right'
                ? ttx + tripCols[i] - 2
                : tripAligns[i] === 'center'
                  ? ttx + tripCols[i] / 2
                  : ttx + 2;
            addText(val, xPos, y + 0.5, {
              size: 6.5,
              color: isNoReal ? COLORS.red : isEspecial ? COLORS.amber : COLORS.dark,
              align: tripAligns[i],
            });
            ttx += tripCols[i];
          });
          y += 5;
        });

        const tripTotalEf = record.trips.reduce(
          (s: number, tItem: any) => s + (tItem.efectivoReal ?? tItem.income - (tItem.cajaComunMonto || 0)),
          0
        );
        const tripTotalCc = record.trips.reduce((s: number, tItem: any) => s + (tItem.cajaComunMonto || 0), 0);
        const tripTotalProd = record.trips.reduce((s: number, tItem: any) => s + (tItem.income || 0), 0);

        ensureSpace(12);
        addLine(ml, w - mr, y);
        y += 2;
        let ttx = ml;
        addText('TOTAL VUELTAS', ttx + 2, y + 0.5, { size: 7, color: COLORS.primary, bold: true });
        ttx += tripCols[0] + tripCols[1] + tripCols[2];
        addText(formatMoney(tripTotalEf), ttx + tripCols[3] - 2, y + 0.5, {
          size: 7,
          color: COLORS.dark,
          bold: true,
          align: 'right',
        });
        ttx += tripCols[3];
        addText(formatMoney(tripTotalCc), ttx + tripCols[4] - 2, y + 0.5, {
          size: 7,
          color: COLORS.dark,
          bold: true,
          align: 'right',
        });
        ttx += tripCols[4];
        addText(formatMoney(tripTotalProd), ttx + tripCols[5] - 2, y + 0.5, {
          size: 7,
          color: COLORS.primary,
          bold: true,
          align: 'right',
        });
        y += 6;
        addText('* Regla contable inmutable: Produccion de Vuelta = Efectivo Ruta + Caja Comun', ml, y, {
          size: 6,
          color: COLORS.dark,
        });
        y += 5;

        if (record.sobrante && record.sobrante !== 0) {
          addText(
            `${record.sobrante > 0 ? 'Sobrante' : 'Faltante'}: ${record.sobrante > 0 ? '+' : ''}${formatMoney(record.sobrante)}`,
            ml,
            y + 0.5,
            { size: 7, color: record.sobrante > 0 ? COLORS.green : COLORS.red, bold: true }
          );
          y += 6;
        }
      }

      if (record.expenses && record.expenses.length > 0) {
        ensureSpace(12);
        addText('Gastos:', ml, y, { size: 8, color: COLORS.dark, bold: true });
        y += 5;
        record.expenses.forEach((exp: any) => {
          ensureSpace(5);
          addText(exp.description, ml + 4, y + 0.5, { size: 7, color: COLORS.dark });
          addText(formatMoney(exp.amount), w - mr - 2, y + 0.5, {
            size: 7,
            color: COLORS.dark,
            align: 'right',
          });
          y += 4;
        });
        addLine(ml, w - mr, y);
        addText('Total Gastos', ml + 4, y + 3, { size: 7, color: COLORS.primary, bold: true });
        addText(formatMoney(record.totalGastos), w - mr - 2, y + 3, {
          size: 7,
          color: COLORS.primary,
          bold: true,
          align: 'right',
        });
        y += 8;
      }
    });
  }

  // ==================== BLOQUE DE FIRMAS DE RESPONSABILIDAD (2 BLOQUES LIMPIOS) ====================
  if (y + 26 > pageH - footerMargin) {
    doc.addPage();
    y = minY + 8;
  } else {
    y += 10;
  }

  const sigGap = 24;
  const sigW = (cw - sigGap) / 2; // 81mm c/u
  const sigLineY = y + 14;

  // Bloque 1: Responsable de Operaciones / Despacho
  addLine(ml, ml + sigW, sigLineY, COLORS.dark);
  addText('Responsable de Operaciones / Despacho', ml + sigW / 2, sigLineY + 4.2, {
    size: 7.5,
    color: COLORS.dark,
    align: 'center',
    bold: true,
  });

  // Bloque 2: Auditoria / Administracion
  const sigRightX = ml + sigW + sigGap;
  addLine(sigRightX, sigRightX + sigW, sigLineY, COLORS.dark);
  addText('Auditoria / Administracion', sigRightX + sigW / 2, sigLineY + 4.2, {
    size: 7.5,
    color: COLORS.dark,
    align: 'center',
    bold: true,
  });
  y = sigLineY + 8;

  // ==================== FOOTER ====================
  const totalPages = doc.getNumberOfPages();
  const generatedStamp = formatReportGeneratedTimestamp();
  const versionStampText = `Versión: ${REPORT_BUILD_VERSION} | Generado: ${generatedStamp}`;
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    const ph = doc.internal.pageSize.getHeight();
    addLine(ml, w - mr, ph - 12);
    addText('Control de Transporte - Auditoria Operativa y Flota', ml, ph - 7, {
      size: 6.5,
      color: COLORS.dark,
      align: 'left',
    });
    addText(`${versionStampText}  •  Pagina ${p} de ${totalPages}`, w - mr, ph - 7, {
      size: 6.5,
      color: COLORS.dark,
      align: 'right',
    });
  }

  return doc;
}

export async function generateReportPDF(data: ReportData): Promise<Blob> {
  const doc = await buildReportPDFDocument(data);
  return doc.output('blob');
}
