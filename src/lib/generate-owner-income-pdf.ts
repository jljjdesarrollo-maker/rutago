import {
  DailyTimelineRow,
  formatMonthNameES,
  formatReportGeneratedTimestamp,
  formatUSD,
  MonthlyAuditStatementPayload,
  OwnerExpenseCategoryAudit,
  REPORT_BUILD_VERSION,
} from './monthly-audit-statement';

export interface RouteFinancialSummary {
  totalProduccionBruta: number;
  efectivoRuta: number;
  cajaComun: number;
  sobrante: number;
  totalEgresosRuta: number;
  gastosRutaDetalle: {
    diesel: number;
    otrosGastosCarretera: number;
    totalGastosCarretera: number;
    totalTickets: number;
  };
  entregas: {
    entregaAyudante: number;
    entregaCompania: number;
    totalEntregado: number;
  };
  kilometrosRecorridos?: number;
  frecuenciasRealizadas?: number;
}

export interface OwnerExpenseCategoryBreakdown {
  id: string;
  name: string;
  icon: string;
  count: number;
  totalAmount: number;
  paidAmount: number;
  pendingBalance: number;
  detalles?: Array<{
    id?: string;
    date: string;
    description: string;
    provider?: string;
    comprobanteRef?: string;
    paymentMethod?: string;
    totalAmount: number;
    paidAmount?: number;
    pendingBalance?: number;
  }>;
}

export interface OwnerIncomeStatementData {
  busId: string;
  monthStr: string;
  monthFormatted: string;
  routeData: RouteFinancialSummary;
  ownerExpenses: {
    categories: OwnerExpenseCategoryBreakdown[];
    totalGastosSocio: number;
    totalPagadoEfectivoTransf: number;
    totalDeudasTalleresPendientes: number;
  };
  saldoLiquidarRuta: number;
  entregaEfectivoAyudante: number;
  retencionCompania: number;
  utilidadNetaRealBolsillo: number;
  utilidadNetaConsolidada: number;
  margenUtilidadPorcentaje: number;
  /** Payload integral unificado proveniente de /api/reports (SSOT Backend) */
  statement?: MonthlyAuditStatementPayload;
}

/** Formateador único de moneda USD para tablas: siempre coloca "$" a la izquierda ($0,000.00). */
function formatDailyMoneyUSD(val: number, opts?: { signed?: boolean }): string {
  const formatted = formatUSD(val, opts).replace(/\s+/g, '');
  if (formatted.endsWith('$')) {
    const clean = formatted.slice(0, -1).replace(/^\$/, '');
    if (clean.startsWith('-') || clean.startsWith('+')) {
      return `${clean[0]}$${clean.slice(1)}`;
    }
    return `$${clean}`;
  }
  return formatted;
}

function formatDateDMY(dateStr: string): string {
  if (!dateStr || !dateStr.includes('-')) return dateStr || '';
  const [y, m, d] = dateStr.split('-');
  return `${d}/${m}/${y}`;
}

function formatDateShortDM(dateStr: string): string {
  if (!dateStr || !dateStr.includes('-')) return dateStr || '';
  const [, m, d] = dateStr.split('-');
  return `${d}/${m}`;
}

function formatKmNumber(km: number): string {
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Math.round(Number(km) || 0));
}

function truncateText(str: string, maxLen: number): string {
  if (!str) return '';
  if (str.length <= maxLen) return str;
  return `${str.slice(0, Math.max(0, maxLen - 1))}…`;
}

function fitTextToWidth(
  doc: import('jspdf').jsPDF,
  str: string,
  maxWidthMm: number
): string {
  if (!str) return '';
  if (doc.getTextWidth(str) <= maxWidthMm) return str;
  let cut = str.length;
  while (cut > 1 && doc.getTextWidth(`${str.slice(0, cut)}...`) > maxWidthMm) {
    cut -= 1;
  }
  return `${str.slice(0, Math.max(1, cut))}...`;
}

function roundDiffDisplay(v: number): number {
  const r = Math.round((Number(v) || 0) * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

function buildFallbackStatementFromData(
  data: OwnerIncomeStatementData
): MonthlyAuditStatementPayload {
  const [yStr, mStr] = (data.monthStr || '2026-01').split('-');
  const y = parseInt(yStr, 10) || 2026;
  const m = parseInt(mStr, 10) || 1;
  const lastDay = new Date(y, m, 0).getDate();
  const startDate = `${yStr}-${mStr}-01`;
  const endDate = `${yStr}-${mStr}-${String(lastDay).padStart(2, '0')}`;

  const ing = data.routeData.totalProduccionBruta || 0;
  const diesel = data.routeData.gastosRutaDetalle?.diesel || 0;
  const otrosGastosCarretera = data.routeData.gastosRutaDetalle?.otrosGastosCarretera || 0;
  const totalGastosCarretera = data.routeData.gastosRutaDetalle?.totalGastosCarretera || 0;
  const totalTickets = data.routeData.gastosRutaDetalle?.totalTickets || 0;
  const totalEgresosRuta = data.routeData.totalEgresosRuta || totalGastosCarretera + totalTickets;
  const entAyu = data.entregaEfectivoAyudante ?? data.routeData.entregas.entregaAyudante ?? 0;
  const entCia = data.retencionCompania ?? data.routeData.entregas.entregaCompania ?? 0;
  const totalEnt = data.saldoLiquidarRuta ?? data.routeData.entregas.totalEntregado ?? entAyu + entCia;
  const saldoCalc = ing - totalEgresosRuta;
  const delta = Math.round((totalEnt - saldoCalc) * 100) / 100;
  const km = data.routeData.kilometrosRecorridos || 0;
  const frecReal = data.routeData.frecuenciasRealizadas || 0;

  return {
    busId: data.busId,
    monthStr: data.monthStr,
    monthFormatted: data.monthFormatted || formatMonthNameES(data.monthStr),
    startDate,
    endDate,
    auditoriaOperativa: {
      diasEsperados: lastDay,
      diasRegistrados: 0,
      diasFaltantes: 0,
      registrosEncontrados: 0,
      missingDates: [],
      asistenciaPct: 0,
      frecuenciasProgramadas: frecReal,
      frecuenciasRealizadas: frecReal,
      frecuenciasNoRealizadas: 0,
      ingresosEspeciales: 0,
      cumplimientoPct: frecReal > 0 ? 100 : 0,
      kilometrosRecorridos: km,
      ingresoPorKm: km > 0 ? ing / km : 0,
      dieselPorKm: km > 0 ? diesel / km : 0,
      kmPorDolarDiesel: diesel > 0 ? km / diesel : 0,
      ingresoPorFrecuencia: frecReal > 0 ? ing / frecReal : 0,
      ingresoPorDiaLaborado: 0,
    },
    estadoResultados: {
      ingresosBrutos: ing,
      efectivoRuta: data.routeData.efectivoRuta || 0,
      cajaComun: data.routeData.cajaComun || 0,
      sobrante: data.routeData.sobrante || 0,
      gastosDiesel: diesel,
      pctDiesel: ing > 0 ? (diesel / ing) * 100 : 0,
      otrosGastosCarretera,
      totalGastosCarretera,
      totalTickets,
      totalEgresosRuta,
      pctEgresosSobreIngreso: ing > 0 ? (totalEgresosRuta / ing) * 100 : 0,
      saldoLiquidarRuta: saldoCalc,
      entregaEfectivoAyudante: entAyu,
      entregaCompania: entCia,
      totalEntregado: totalEnt,
      gastosDirectosSocio: data.ownerExpenses.totalGastosSocio || 0,
      utilidadNetaFinal: data.utilidadNetaConsolidada,
      utilidadNetaBolsillo: data.utilidadNetaRealBolsillo,
      margenUtilidadFinalPct: ing > 0 ? (data.utilidadNetaConsolidada / ing) * 100 : 0,
    },
    conciliacion: {
      ingresosBrutos: ing,
      egresosRuta: totalEgresosRuta,
      saldoCalculadoRuta: saldoCalc,
      entregaAyudante: entAyu,
      entregaCompania: entCia,
      totalEntregado: totalEnt,
      delta,
      cuadra: Math.abs(delta) < 0.01,
      estado: Math.abs(delta) < 0.01 ? 'CUADRE_EXACTO' : delta > 0 ? 'SOBRANTE' : 'FALTANTE',
      flujoSocio: {
        recibidoEnManoAyudante: entAyu,
        retenidoCompania: entCia,
        descontadoGastosDirectos: data.ownerExpenses.totalGastosSocio || 0,
        pagadoGastosDirectos: data.ownerExpenses.totalPagadoEfectivoTransf || 0,
        deudaPendienteTalleres: data.ownerExpenses.totalDeudasTalleresPendientes || 0,
        saldoNetoEnManoTrasGastos: data.utilidadNetaRealBolsillo,
        saldoNetoFinalConsolidado: data.utilidadNetaConsolidada,
      },
    },
    gastosSocio: {
      categories: data.ownerExpenses.categories.map((c) => ({
        ...c,
        detalles: (c.detalles || []).map((d, idx) => ({
          id: d.id || `${c.id}-${idx}`,
          date: d.date,
          description: d.description,
          provider: d.provider,
          comprobanteRef: d.comprobanteRef,
          paymentMethod: d.paymentMethod || 'EFECTIVO',
          totalAmount: d.totalAmount,
          paidAmount: d.paidAmount ?? d.totalAmount,
          pendingBalance: d.pendingBalance ?? 0,
        })),
      })) as OwnerExpenseCategoryAudit[],
      totalGastosSocio: data.ownerExpenses.totalGastosSocio,
      totalPagadoEfectivoTransf: data.ownerExpenses.totalPagadoEfectivoTransf,
      totalDeudasTalleresPendientes: data.ownerExpenses.totalDeudasTalleresPendientes,
      cantidadMovimientos: data.ownerExpenses.categories.reduce((s, c) => s + c.count, 0),
    },
    anexoDiario: [],
    totalesAnexo: {
      frecRealizadas: frecReal,
      produccionBruta: ing,
      egresosRuta: totalEgresosRuta,
      entregaCompania: entCia,
      entregaAyudante: entAyu,
      totalEntregado: totalEnt,
      kmRecorridos: km,
    },
    anomaliasControl: {
      diasFaltantes: [],
      kmCeroDias: [],
      kmAtipicosDias: [],
      frecCeroDias: [],
      promedioKmDiario: 0,
      rendimientoKmPorDolarDiesel: diesel > 0 ? km / diesel : 0,
      gastoAltoDias: [],
      sinEntregaCompaniaDias: [],
      totalAlertas: 0,
      resumenAlertas: [],
    },
  };
}

/**
 * Construye el documento jsPDF de 2 páginas para el Estado de Resultados Integral
 * y Anexo de Trazabilidad Diaria (formato A4 vertical, moneda USD $0,000.00).
 */
export async function buildOwnerIncomeStatementDocument(
  data: OwnerIncomeStatementData,
  jsPDFOverride?: typeof import('jspdf').jsPDF
) {
  const jsPDF = jsPDFOverride ?? (await import('jspdf')).jsPDF;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 12;
  const contentWidth = pageWidth - margin * 2; // 186mm

  type RGBTuple = readonly [number, number, number];
  const setTextRGB = (c: RGBTuple) => doc.setTextColor(c[0], c[1], c[2]);
  const setFillRGB = (c: RGBTuple) => doc.setFillColor(c[0], c[1], c[2]);
  const setDrawRGB = (c: RGBTuple) => doc.setDrawColor(c[0], c[1], c[2]);

  // Paleta Institucional Cooperativa Vilcabambaturis
  const COLOR_PRIMARY: RGBTuple = [145, 45, 38]; // #912D26
  const COLOR_DARK: RGBTuple = [38, 38, 38];
  const COLOR_MUTED: RGBTuple = [100, 105, 115];
  const COLOR_BG_ROW: RGBTuple = [248, 249, 250];
  const COLOR_BG_CARD: RGBTuple = [248, 242, 241];
  const COLOR_EMERALD: RGBTuple = [6, 95, 70];
  const COLOR_EMERALD_BG: RGBTuple = [236, 253, 245];
  const COLOR_ROSE: RGBTuple = [159, 18, 57];
  const COLOR_ROSE_BG: RGBTuple = [255, 241, 242];
  const COLOR_AMBER: RGBTuple = [146, 64, 14];
  const COLOR_AMBER_BG: RGBTuple = [254, 243, 199];
  const COLOR_LINE: RGBTuple = [225, 228, 232];

  const stmt = data.statement || buildFallbackStatementFromData(data);
  const op = stmt.auditoriaOperativa;
  const er = stmt.estadoResultados;
  const conc = stmt.conciliacion;
  const socioExp = stmt.gastosSocio;

  const periodoEval = `${formatDateDMY(stmt.startDate)} al ${formatDateDMY(stmt.endDate)}`;
  const nowExport = new Date();
  const fechaEmision = nowExport.toLocaleDateString('es-EC');
  const generatedStamp = formatReportGeneratedTimestamp(nowExport);
  const versionStampText = `Versión: ${REPORT_BUILD_VERSION} | Generado: ${generatedStamp}`;

  const drawFooter = (pageNum: number, totalPages: number) => {
    setDrawRGB(COLOR_LINE);
    doc.setLineWidth(0.25);
    doc.line(margin, pageHeight - 11, pageWidth - margin, pageHeight - 11);
    doc.setFontSize(6.4);
    doc.setFont('helvetica', 'normal');
    setTextRGB(COLOR_MUTED);
    doc.text(
      `Cooperativa de Transportes Vilcabambaturis  •  Unidad ${stmt.busId}  •  ${stmt.monthFormatted}`,
      margin,
      pageHeight - 6.5
    );
    doc.text(
      `${versionStampText}  •  Página ${pageNum} de ${totalPages}`,
      pageWidth - margin,
      pageHeight - 6.5,
      { align: 'right' }
    );
  };

  // ============================================================================
  // PÁGINA 1: RESUMEN EJECUTIVO, AUDITORÍA Y CONCILIACIÓN
  // ============================================================================
  setFillRGB(COLOR_PRIMARY);
  doc.rect(0, 0, pageWidth, 23, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('COOPERATIVA DE TRANSPORTES VILCABAMBATURIS', pageWidth / 2, 8.5, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text('ESTADO DE RESULTADOS INTEGRAL Y LIQUIDACIÓN NETA MENSUAL', pageWidth / 2, 14, {
    align: 'center',
  });

  doc.setFontSize(7.5);
  doc.text(
    `Unidad: ${stmt.busId}  |  Mes Contable: ${stmt.monthFormatted}  |  Período Evaluado: ${periodoEval}  |  Emisión: ${fechaEmision}`,
    pageWidth / 2,
    19.5,
    { align: 'center' }
  );

  let y = 27.5;

  // --- BLOQUE 1: AUDITORÍA OPERATIVA Y KPIs DE RENDIMIENTO ---
  setTextRGB(COLOR_PRIMARY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('1. AUDITORÍA OPERATIVA Y KPIs DE RENDIMIENTO', margin, y);
  y += 3.5;

  const gap = 3.2;
  const cardW = (contentWidth - gap * 3) / 4; // 44.1mm
  const cardH = 13.4;
  const cardPadX = 2.8;
  const cardInnerW = cardW - cardPadX * 2;

  const auditOk = op.diasFaltantes === 0 && op.diasEsperados > 0;
  const auditColor: RGBTuple = auditOk ? COLOR_EMERALD : op.diasRegistrados > 0 ? COLOR_AMBER : COLOR_ROSE;
  const cumpColor: RGBTuple =
    op.cumplimientoPct >= 90 ? COLOR_EMERALD : op.cumplimientoPct >= 75 ? COLOR_AMBER : COLOR_ROSE;
  const dieselKmColor: RGBTuple =
    er.pctDiesel <= 35 ? COLOR_EMERALD : er.pctDiesel <= 42 ? COLOR_AMBER : COLOR_ROSE;

  const drawKpiCard = (
    x: number,
    cy: number,
    label: string,
    value: string,
    sub: string,
    valColor: RGBTuple
  ) => {
    setFillRGB(COLOR_BG_CARD);
    setDrawRGB([230, 234, 240]);
    doc.setLineWidth(0.2);
    doc.roundedRect(x, cy, cardW, cardH, 1.6, 1.6, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.7);
    setTextRGB(COLOR_MUTED);
    doc.text(fitTextToWidth(doc, label, cardInnerW), x + cardPadX, cy + 3.8);

    doc.setFont('helvetica', 'bold');
    let valFontSize = 8.8;
    doc.setFontSize(valFontSize);
    while (valFontSize > 6.8 && doc.getTextWidth(value) > cardInnerW) {
      valFontSize -= 0.4;
      doc.setFontSize(valFontSize);
    }
    setTextRGB(valColor);
    doc.text(value, x + cardPadX, cy + 8.3);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.5);
    setTextRGB(COLOR_DARK);
    doc.text(fitTextToWidth(doc, sub, cardInnerW), x + cardPadX, cy + 11.7);
  };

  // Fila 1 de KPIs (Auditoría y Frecuencias)
  const diasLabel =
    op.diasEsperados > 0 ? `${op.diasRegistrados} / ${op.diasEsperados}` : `${op.diasRegistrados}`;
  const diasSub =
    op.diasFaltantes > 0
      ? `Faltan ${op.diasFaltantes} día(s) | ${op.registrosEncontrados} planillas`
      : `Cobertura completa (${op.registrosEncontrados} planillas)`;

  drawKpiCard(margin, y, 'DÍAS ESPERADOS / REG.', diasLabel, diasSub, auditColor);
  drawKpiCard(
    margin + (cardW + gap) * 1,
    y,
    'FREC. PROGRAMADAS',
    `${op.frecuenciasProgramadas}`,
    `No realizadas: ${op.frecuenciasNoRealizadas}`,
    COLOR_DARK
  );
  drawKpiCard(
    margin + (cardW + gap) * 2,
    y,
    'FREC. REALIZADAS',
    `${op.frecuenciasRealizadas}`,
    `Cumplimiento: ${op.cumplimientoPct.toFixed(1)}%`,
    cumpColor
  );
  drawKpiCard(
    margin + (cardW + gap) * 3,
    y,
    'INGRESOS ESPECIALES',
    `${op.ingresosEspeciales}`,
    'Fletes / Turnos adicionales',
    COLOR_AMBER
  );
  y += cardH + 2.6;

  // Fila 2 de KPIs (Eficiencia Física)
  drawKpiCard(
    margin,
    y,
    'KILÓMETROS RECORRIDOS',
    `${formatKmNumber(op.kilometrosRecorridos)} km`,
    `Ingreso/Km: ${formatUSD(op.ingresoPorKm)}/km`,
    COLOR_DARK
  );
  drawKpiCard(
    margin + (cardW + gap) * 1,
    y,
    'COSTO DIÉSEL / KM',
    `${formatUSD(op.dieselPorKm)}/km`,
    `Diésel: ${er.pctDiesel.toFixed(1)}% de prod.`,
    dieselKmColor
  );
  drawKpiCard(
    margin + (cardW + gap) * 2,
    y,
    'INGRESO / FRECUENCIA',
    formatUSD(op.ingresoPorFrecuencia),
    `Base: ${op.frecuenciasRealizadas} frecuencias`,
    COLOR_DARK
  );
  drawKpiCard(
    margin + (cardW + gap) * 3,
    y,
    'INGRESO / DÍA LABORADO',
    formatUSD(op.ingresoPorDiaLaborado),
    `Base: ${op.diasRegistrados} días con caja`,
    COLOR_EMERALD
  );
  y += cardH + 3.2;

  // Alertas operativas en flujo vertical secuencial (sin posiciones fijas ni solapamiento con Sección 2)
  const frecCeroAlertRows = (stmt.anexoDiario || []).filter(
    (r) => r.tieneRegistro && r.produccionBruta > 0 && r.frecRealizadas === 0
  );

  const drawAlertBanner = (
    message: string,
    bgColor: RGBTuple,
    borderColor: RGBTuple,
    textColor: RGBTuple
  ) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.4);
    const lines = doc.splitTextToSize(message, contentWidth - 6) as string[];
    const lineH = 3.4;
    const bannerH = Math.max(5.8, lines.length * lineH + 2.4);
    setFillRGB(bgColor);
    setDrawRGB(borderColor);
    doc.setLineWidth(0.28);
    doc.roundedRect(margin, y, contentWidth, bannerH, 1.1, 1.1, 'FD');
    setTextRGB(textColor);
    lines.forEach((line, idx) => {
      doc.text(line, margin + 2.8, y + 3.7 + idx * lineH);
    });
    // Margen inferior equivalente a ~14px (3.8mm) debajo de cada banner de alerta
    y += bannerH + 3.8;
  };

  let alertCount = 0;
  if (op.diasFaltantes > 0) {
    const missingDatesFmt = op.missingDates.map(formatDateDMY).join(', ');
    drawAlertBanner(
      `Atención: ${op.diasFaltantes} fecha(s) sin registro de caja: ${missingDatesFmt}`,
      COLOR_AMBER_BG,
      COLOR_AMBER,
      COLOR_AMBER
    );
    alertCount += 1;
  }
  if (frecCeroAlertRows.length > 0) {
    const frecCeroTexto = frecCeroAlertRows
      .map((r) => `${formatDateDMY(r.fecha)} (${formatDailyMoneyUSD(r.produccionBruta)}, ${formatKmNumber(r.kmRecorridos)} km, 0 frec.)`)
      .join('; ');
    drawAlertBanner(
      `Revisión operativa: Producción y Km registrados con 0 frecuencias en ${frecCeroTexto}`,
      [254, 242, 242],
      COLOR_ROSE,
      COLOR_ROSE
    );
    alertCount += 1;
  }

  // Margen superior (~16px = 4.3mm) + altura ascendente del título 9pt (~2.5mm) para separación limpia garantizada
  y += alertCount > 0 ? 6.8 : 4.8;

  // --- BLOQUE 2: ESTADO DE RESULTADOS INTEGRAL Y LIQUIDACIÓN NETA DEL SOCIO ---
  setTextRGB(COLOR_PRIMARY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('2. ESTADO DE RESULTADOS INTEGRAL Y LIQUIDACIÓN NETA DEL SOCIO', margin, y);
  y += 3.2;

  // Cabecera tabla cascada
  setFillRGB(COLOR_DARK);
  doc.rect(margin, y, contentWidth, 5.2, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.text('Concepto Contable y Operativo', margin + 2.5, y + 3.6);
  doc.text('Valor (USD)', margin + contentWidth - 32, y + 3.6, { align: 'right' });
  doc.text('% / Ingreso', margin + contentWidth - 2.5, y + 3.6, { align: 'right' });
  y += 5.2;

  const pctIng = (val: number) =>
    er.ingresosBrutos > 0 ? `${((val / er.ingresosBrutos) * 100).toFixed(1)}%` : '0.0%';

  const kpiRows: Array<{
    label: string;
    val: string;
    pct: string;
    isBold: boolean;
    color: RGBTuple;
    highlight?: boolean;
    subline?: boolean;
  }> = [
    {
      label: `(+) Ingresos Brutos de Boletaje (${op.frecuenciasRealizadas} Frec. Realizadas / ${op.frecuenciasProgramadas} Prog.)`,
      val: formatUSD(er.ingresosBrutos, { signed: true }),
      pct: '100.0%',
      isBold: true,
      color: COLOR_DARK,
    },
    {
      label: '     • Efectivo en Ruta (Recaudación Directa)',
      val: formatUSD(er.efectivoRuta),
      pct: pctIng(er.efectivoRuta),
      isBold: false,
      color: COLOR_MUTED,
      subline: true,
    },
    {
      label: '     • Caja Común / Transferencias Oficina',
      val: formatUSD(er.cajaComun),
      pct: pctIng(er.cajaComun),
      isBold: false,
      color: COLOR_MUTED,
      subline: true,
    },
  ];

  if (Math.abs(er.sobrante) >= 0.01) {
    kpiRows.push({
      label: '     • Ajuste Sobrante / Faltante Registrado en Caja',
      val: formatUSD(er.sobrante, { signed: true }),
      pct: pctIng(er.sobrante),
      isBold: false,
      color: er.sobrante >= 0 ? COLOR_EMERALD : COLOR_ROSE,
      subline: true,
    });
  }

  kpiRows.push(
    {
      label: '(-) Total Egresos de Carretera (Diésel, Otros Gastos de Ruta, Tickets)',
      val: `-${formatUSD(er.totalEgresosRuta)}`,
      pct: pctIng(er.totalEgresosRuta),
      isBold: false,
      color: COLOR_DARK,
    },
    {
      label: '(=) Saldo a Liquidar de Ruta (Entregas)',
      val: formatUSD(er.saldoLiquidarRuta),
      pct: pctIng(er.saldoLiquidarRuta),
      isBold: true,
      color: COLOR_DARK,
    },
    {
      label: '     • Entrega Efectivo Ayudante (Caja Directa al Socio)',
      val: formatUSD(er.entregaEfectivoAyudante),
      pct: pctIng(er.entregaEfectivoAyudante),
      isBold: false,
      color: COLOR_MUTED,
      subline: true,
    },
    {
      label: '     • Entrega Compañía (Retenciones / Caja Común)',
      val: formatUSD(er.entregaCompania),
      pct: pctIng(er.entregaCompania),
      isBold: false,
      color: COLOR_MUTED,
      subline: true,
    },
    {
      label: '(-) Gastos Directos del Socio Propietario (8 Categorías)',
      val: `-${formatUSD(er.gastosDirectosSocio)}`,
      pct: pctIng(er.gastosDirectosSocio),
      isBold: false,
      color: COLOR_DARK,
    },
    {
      label: '(=) UTILIDAD NETA FINAL DEL SOCIO (Entregas - Gastos Directos Socio)',
      val: formatUSD(er.utilidadNetaFinal),
      pct: `${er.margenUtilidadFinalPct.toFixed(1)}%`,
      isBold: true,
      color: er.utilidadNetaFinal >= 0 ? COLOR_EMERALD : COLOR_ROSE,
      highlight: true,
    }
  );

  kpiRows.forEach((row, idx) => {
    const rowH = row.highlight ? 5.6 : row.subline ? 4.3 : 4.9;
    if (row.highlight) {
      setFillRGB(er.utilidadNetaFinal >= 0 ? COLOR_EMERALD_BG : COLOR_ROSE_BG);
      doc.rect(margin, y, contentWidth, rowH, 'F');
    } else if (idx % 2 === 1) {
      setFillRGB(COLOR_BG_ROW);
      doc.rect(margin, y, contentWidth, rowH, 'F');
    }

    doc.setFont('helvetica', row.isBold ? 'bold' : 'normal');
    doc.setFontSize(row.highlight ? 7.8 : row.subline ? 6.8 : 7.3);
    setTextRGB(row.color);

    const baseline = y + (row.highlight ? 3.9 : row.subline ? 3.1 : 3.5);
    doc.text(row.label, margin + 2.5, baseline);
    doc.text(row.val, margin + contentWidth - 32, baseline, { align: 'right' });
    doc.text(row.pct, margin + contentWidth - 2.5, baseline, { align: 'right' });

    setDrawRGB(COLOR_LINE);
    doc.setLineWidth(0.15);
    doc.line(margin, y + rowH, margin + contentWidth, y + rowH);
    y += rowH;
  });

  y += 3.8;

  // --- BLOQUE 3: CUADRE DE CAJA Y CONCILIACIÓN FINAL ---
  setTextRGB(COLOR_PRIMARY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('3. CUADRE DE CAJA Y CONCILIACIÓN FINAL', margin, y);
  y += 3;

  const boxH = 22.5;
  doc.setFillColor(250, 250, 252);
  setDrawRGB(COLOR_LINE);
  doc.setLineWidth(0.3);
  doc.roundedRect(margin, y, contentWidth, boxH, 1.5, 1.5, 'FD');

  // Ecuación explícita de cuadre
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  setTextRGB(COLOR_DARK);
  const diffDisplay = roundDiffDisplay(conc.saldoCalculadoRuta - conc.totalEntregado);
  doc.text(
    `Verificación: (Ingresos ${formatUSD(conc.ingresosBrutos)} - Egresos Ruta ${formatUSD(conc.egresosRuta)}) - (Ayudante ${formatUSD(conc.entregaAyudante)} + Compañía ${formatUSD(conc.entregaCompania)}) = Delta ${formatUSD(diffDisplay)}`,
    margin + 2.5,
    y + 4.3
  );

  // Badge CUADRE EXACTO / DESCUADRE
  const badgeText = conc.cuadra
    ? `CUADRE EXACTO (Delta: ${formatUSD(0)})`
    : conc.estado === 'SOBRANTE'
      ? `SOBRANTE EN CAJA (+${formatUSD(conc.delta)})`
      : `DESCUADRE DE CAJA (${formatUSD(conc.delta)})`;
  setFillRGB(conc.cuadra ? COLOR_EMERALD_BG : COLOR_ROSE_BG);
  doc.roundedRect(margin + 2.5, y + 6.2, 64, 4.6, 1, 1, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  setTextRGB(conc.cuadra ? COLOR_EMERALD : COLOR_ROSE);
  doc.text(badgeText, margin + 4.5, y + 9.4);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  setTextRGB(COLOR_MUTED);
  doc.text(
    `Saldo a Liquidar: ${formatUSD(conc.saldoCalculadoRuta)}  |  Total Entregado: ${formatUSD(conc.totalEntregado)}`,
    margin + contentWidth - 2.5,
    y + 9.4,
    { align: 'right' }
  );

  // Flujo del Socio (4 sub-cajas)
  const flowY = y + 12.2;
  const flowColW = (contentWidth - 5) / 4;
  const flujo = conc.flujoSocio;
  const flowItems: Array<{ label: string; val: string; color: RGBTuple }> = [
    {
      label: 'RECIBIDO EN MANO (AYUDANTE)',
      val: formatUSD(flujo.recibidoEnManoAyudante),
      color: COLOR_EMERALD,
    },
    {
      label: 'RETENIDO COMPAÑÍA',
      val: formatUSD(flujo.retenidoCompania),
      color: COLOR_DARK,
    },
    {
      label: 'DESCONTADO GASTOS SOCIO',
      val: `-${formatUSD(flujo.descontadoGastosDirectos)}`,
      color: COLOR_ROSE,
    },
    {
      label: 'SALDO NETO FINAL SOCIO',
      val: formatUSD(flujo.saldoNetoFinalConsolidado),
      color: flujo.saldoNetoFinalConsolidado >= 0 ? COLOR_EMERALD : COLOR_ROSE,
    },
  ];

  flowItems.forEach((item, idx) => {
    const fx = margin + 2.5 + idx * flowColW;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.5);
    setTextRGB(COLOR_MUTED);
    doc.text(item.label, fx, flowY + 2.8);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    setTextRGB(item.color);
    doc.text(item.val, fx, flowY + 7.2);
  });

  y += boxH + 4;

  // --- BLOQUE 4: DESGLOSE DE GASTOS DE RUTA Y GASTOS DIRECTOS DEL SOCIO ---
  setTextRGB(COLOR_PRIMARY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('4. DESGLOSE DE GASTOS DE RUTA Y GASTOS DIRECTOS DEL SOCIO', margin, y);
  y += 3.2;

  // 4A. Tabla Gastos de Ruta
  doc.setFillColor(65, 65, 65);
  doc.rect(margin, y, contentWidth, 5, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.text('Rubro de Carretera (Pagado por Ayudante / Chofer)', margin + 2.5, y + 3.5);
  doc.text('Total Desembolsado (USD)', margin + contentWidth - 2.5, y + 3.5, { align: 'right' });
  y += 5;

  const rutaRows = [
    {
      name: `Combustible Diésel (${er.pctDiesel.toFixed(1)}% de producción bruta)`,
      amount: er.gastosDiesel,
    },
    {
      name: 'Otros Gastos de Carretera (Chofer, ayudante, peajes, andenes)',
      amount: er.otrosGastosCarretera,
    },
    {
      name: 'Tickets de Terminal / Andén',
      amount: er.totalTickets,
    },
  ];

  rutaRows.forEach((r, i) => {
    if (i % 2 === 1) {
      setFillRGB(COLOR_BG_ROW);
      doc.rect(margin, y, contentWidth, 4.4, 'F');
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    setTextRGB(COLOR_DARK);
    doc.text(r.name, margin + 2.5, y + 3.1);
    doc.text(formatUSD(r.amount), margin + contentWidth - 2.5, y + 3.1, { align: 'right' });
    y += 4.4;
  });

  doc.setFillColor(232, 234, 237);
  doc.rect(margin, y, contentWidth, 4.8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  setTextRGB(COLOR_DARK);
  doc.text('TOTAL EGRESOS DE RUTA', margin + 2.5, y + 3.4);
  doc.text(formatUSD(er.totalEgresosRuta), margin + contentWidth - 2.5, y + 3.4, {
    align: 'right',
  });
  y += 7;

  // 4B. Tabla Gastos Directos del Socio (8 Categorías + Detalle/Fecha/Comprobante)
  // Geometria estricta por columnas dentro de contentWidth = 186mm:
  // Col0 Categoria [0..50] | Col1 Cant [50..61] | Col2 Costo [61..82] | Col3 Pagado [82..103] | Col4 Deuda [103..124] | Gutter 5mm | Col5 Detalle [129..186]
  const expCols = {
    catX: margin + 2,
    catMaxW: 47,
    cantCenterX: margin + 55.5,
    totalRightX: margin + 81,
    paidRightX: margin + 102,
    debtRightX: margin + 123,
    detailX: margin + 129,
    detailMaxW: contentWidth - 131, // 55mm
    dividers: [margin + 50, margin + 61, margin + 82, margin + 103, margin + 125],
  };

  setFillRGB(COLOR_PRIMARY);
  doc.rect(margin, y, contentWidth, 5.2, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  doc.text('Categoría (8 Rubros del Socio)', expCols.catX, y + 3.6);
  doc.text('Cant.', expCols.cantCenterX, y + 3.6, { align: 'center' });
  doc.text('Costo Total', expCols.totalRightX, y + 3.6, { align: 'right' });
  doc.text('Pagado', expCols.paidRightX, y + 3.6, { align: 'right' });
  doc.text('Saldo Deuda', expCols.debtRightX, y + 3.6, { align: 'right' });
  doc.text('Detalle / Fecha / Comprobante', expCols.detailX, y + 3.6);
  y += 5.2;

  const extraNotasDetalle: string[] = [];
  const row4BH = 4.4;

  socioExp.categories.forEach((cat, i) => {
    if (i % 2 === 1) {
      setFillRGB(COLOR_BG_ROW);
      doc.rect(margin, y, contentWidth, row4BH, 'F');
    }

    const hasMovement = cat.totalAmount > 0 || cat.count > 0;
    doc.setFont('helvetica', hasMovement ? 'bold' : 'normal');
    doc.setFontSize(6.6);
    setTextRGB(hasMovement ? COLOR_DARK : COLOR_MUTED);
    doc.text(fitTextToWidth(doc, cat.name, expCols.catMaxW), expCols.catX, y + 3.1);

    doc.setFont('helvetica', hasMovement ? 'bold' : 'normal');
    doc.text(cat.count.toString(), expCols.cantCenterX, y + 3.1, { align: 'center' });
    doc.text(formatUSD(cat.totalAmount), expCols.totalRightX, y + 3.1, { align: 'right' });
    doc.text(formatUSD(cat.paidAmount), expCols.paidRightX, y + 3.1, { align: 'right' });

    if (cat.pendingBalance > 0) {
      setTextRGB(COLOR_ROSE);
      doc.setFont('helvetica', 'bold');
    } else {
      setTextRGB(hasMovement ? COLOR_DARK : COLOR_MUTED);
      doc.setFont('helvetica', 'normal');
    }
    doc.text(formatUSD(cat.pendingBalance), expCols.debtRightX, y + 3.1, { align: 'right' });

    // Detalle / Fecha / Comprobante estrictamente en su columna
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.0);
    setTextRGB(hasMovement ? COLOR_DARK : COLOR_MUTED);
    if (hasMovement) {
      const detList = cat.detalles || [];
      let detailStr = `${cat.count} mov. registrado(s)`;
      if (detList.length > 0) {
        const d0 = detList[0];
        const refPart = d0.comprobanteRef ? ` (${d0.comprobanteRef})` : '';
        detailStr = `${formatDateShortDM(d0.date)} ${d0.description}${refPart}`;
        if (detList.length > 1) {
          detailStr = `${detailStr} +${detList.length - 1}`;
          detList.forEach((d) => {
            const ref = d.comprobanteRef ? ` [Ref: ${d.comprobanteRef}]` : '';
            extraNotasDetalle.push(
              `${cat.name}: ${formatDateDMY(d.date)} - ${d.description}${ref} (${formatUSD(d.totalAmount)})`
            );
          });
        }
      }
      doc.text(fitTextToWidth(doc, detailStr, expCols.detailMaxW), expCols.detailX, y + 3.1);
    } else {
      doc.text('Sin movimiento en el periodo', expCols.detailX, y + 3.1);
    }

    // Divisores sutiles de celda para evitar fusion visual entre Saldo Deuda y Detalle
    doc.setDrawColor(232, 235, 240);
    doc.setLineWidth(0.12);
    expCols.dividers.forEach((dx) => {
      doc.line(dx, y, dx, y + row4BH);
    });
    setDrawRGB(COLOR_LINE);
    doc.setLineWidth(0.15);
    doc.line(margin, y + row4BH, margin + contentWidth, y + row4BH);
    y += row4BH;
  });

  // Fila Total Gastos Socio
  doc.setFillColor(232, 234, 237);
  doc.rect(margin, y, contentWidth, 5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  setTextRGB(COLOR_DARK);
  doc.text('TOTAL GASTOS DEL SOCIO', expCols.catX, y + 3.5);
  doc.text(socioExp.cantidadMovimientos.toString(), expCols.cantCenterX, y + 3.5, { align: 'center' });
  doc.text(formatUSD(socioExp.totalGastosSocio), expCols.totalRightX, y + 3.5, { align: 'right' });
  doc.text(formatUSD(socioExp.totalPagadoEfectivoTransf), expCols.paidRightX, y + 3.5, {
    align: 'right',
  });
  setTextRGB(socioExp.totalDeudasTalleresPendientes > 0 ? COLOR_ROSE : COLOR_DARK);
  doc.text(formatUSD(socioExp.totalDeudasTalleresPendientes), expCols.debtRightX, y + 3.5, {
    align: 'right',
  });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.0);
  setTextRGB(COLOR_MUTED);
  doc.text(
    socioExp.totalDeudasTalleresPendientes > 0 ? 'Con saldo pendiente taller' : 'Liquidado 100%',
    expCols.detailX,
    y + 3.5
  );
  y += 6.2;

  if (extraNotasDetalle.length > 0 && y < pageHeight - 28) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.2);
    setTextRGB(COLOR_MUTED);
    doc.text('Detalle de comprobantes múltiples del socio:', margin, y);
    y += 3;
    doc.setFont('helvetica', 'normal');
    extraNotasDetalle.slice(0, 4).forEach((note) => {
      if (y < pageHeight - 18) {
        doc.text(`• ${truncateText(note, 118)}`, margin + 1.5, y);
        y += 2.8;
      }
    });
  }

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(6.2);
  setTextRGB(COLOR_MUTED);
  doc.text(
    'Regla de No-Duplicidad Financiera: Los gastos pagados en carretera por ayudante/chofer ya fueron deducidos en ruta y no se duplican en los rubros del socio.',
    margin,
    pageHeight - 14.5
  );

  drawFooter(1, 2);

  // ============================================================================
  // PÁGINA 2: ANEXO DE TRAZABILIDAD DIARIA (DÍA 01 AL ÚLTIMO DÍA DEL MES)
  // ============================================================================
  doc.addPage();

  setFillRGB(COLOR_PRIMARY);
  doc.rect(0, 0, pageWidth, 20, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.text('ANEXO DE TRAZABILIDAD DIARIA (CRONOLOGÍA DEL MES)', pageWidth / 2, 8.5, {
    align: 'center',
  });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(
    `Cooperativa de Transportes Vilcabambaturis  |  Unidad: ${stmt.busId}  |  Mes Contable: ${stmt.monthFormatted}  |  Período: ${periodoEval}`,
    pageWidth / 2,
    15,
    { align: 'center' }
  );

  let y2 = 25;

  setTextRGB(COLOR_PRIMARY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text(
    `REGISTRO DIARIO DE OPERACIÓN Y CAJA (${op.diasRegistrados} de ${op.diasEsperados} días registrados)`,
    margin,
    y2
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  setTextRGB(COLOR_MUTED);
  doc.text(
    `Frecuencias: ${op.frecuenciasRealizadas} real. / ${op.frecuenciasProgramadas} prog. (${op.cumplimientoPct.toFixed(1)}%)`,
    margin + contentWidth,
    y2,
    { align: 'right' }
  );
  y2 += 3.5;

  // Columnas: Fecha | Frec. | Prod. Bruta | Egresos Ruta | Ent. Compañía | Ent. Ayudante | Total Entregado | Km Recorridos
  // Ancho total = 186mm con separadores verticales y padding de 2.4mm para evitar solapamiento del signo "$"
  const colWidths = [22, 16, 25, 25, 25, 25, 27, 21]; // sum = 186
  const colHeaders = [
    'Fecha',
    'Frec.',
    'Prod. Bruta',
    'Egresos Ruta',
    'Ent. Compañía',
    'Ent. Ayudante',
    'Total Entregado',
    'Km Recorridos',
  ];
  const colAligns: Array<'left' | 'center' | 'right'> = [
    'left',
    'center',
    'right',
    'right',
    'right',
    'right',
    'right',
    'right',
  ];

  const drawTimelineHeader = (ry: number) => {
    setFillRGB(COLOR_DARK);
    doc.rect(margin, ry, contentWidth, 6, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.6);
    let cx = margin;
    colHeaders.forEach((h, i) => {
      const align = colAligns[i];
      const tx =
        align === 'right'
          ? cx + colWidths[i] - 2.4
          : align === 'center'
            ? cx + colWidths[i] / 2
            : cx + 2;
      doc.text(h, tx, ry + 4.1, { align });
      cx += colWidths[i];
    });
    return ry + 6;
  };

  y2 = drawTimelineHeader(y2);

  const timeline: DailyTimelineRow[] = stmt.anexoDiario || [];
  const rowH = 5.3;
  const frecCeroNotes: string[] = [];

  timeline.forEach((row, idx) => {
    if (!row.tieneRegistro) {
      setFillRGB(COLOR_AMBER_BG);
      doc.rect(margin, y2, contentWidth, rowH, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.5);
      setTextRGB(COLOR_AMBER);
      doc.text(formatDateDMY(row.fecha), margin + 2, y2 + 3.6);
      doc.text(
        row.mensajeAuditor || 'SIN REGISTRO DE CAJA / PENDIENTE DE AUDITORÍA',
        margin + colWidths[0] + (contentWidth - colWidths[0]) / 2,
        y2 + 3.6,
        { align: 'center' }
      );
      setDrawRGB(COLOR_LINE);
      doc.setLineWidth(0.15);
      doc.line(margin, y2 + rowH, margin + contentWidth, y2 + rowH);
      y2 += rowH;
      return;
    }

    const isFrecCeroWarning = row.produccionBruta > 0 && row.frecRealizadas === 0;
    if (isFrecCeroWarning) {
      frecCeroNotes.push(
        `${formatDateDMY(row.fecha)} (${formatUSD(row.produccionBruta)} y ${formatKmNumber(row.kmRecorridos)} km con 0 frec.)`
      );
      doc.setFillColor(254, 242, 242);
      doc.rect(margin, y2, contentWidth, rowH, 'F');
    } else if (idx % 2 === 1) {
      setFillRGB(COLOR_BG_ROW);
      doc.rect(margin, y2, contentWidth, rowH, 'F');
    }

    const vals = [
      formatDateDMY(row.fecha),
      isFrecCeroWarning ? '0 (!)' : row.frecRealizadas.toString(),
      formatDailyMoneyUSD(row.produccionBruta),
      formatDailyMoneyUSD(row.egresosRuta),
      formatDailyMoneyUSD(row.entregaCompania),
      formatDailyMoneyUSD(row.entregaAyudante),
      formatDailyMoneyUSD(row.totalEntregado),
      formatKmNumber(row.kmRecorridos),
    ];

    doc.setFontSize(6.5);
    let cx = margin;
    vals.forEach((val, i) => {
      const align = colAligns[i];
      if (i === 1 && isFrecCeroWarning) {
        doc.setFont('helvetica', 'bold');
        setTextRGB(COLOR_ROSE);
      } else if (i === 6) {
        doc.setFont('helvetica', 'bold');
        setTextRGB(COLOR_DARK);
      } else {
        doc.setFont('helvetica', 'normal');
        setTextRGB(COLOR_DARK);
      }
      const tx =
        align === 'right'
          ? cx + colWidths[i] - 2.4
          : align === 'center'
            ? cx + colWidths[i] / 2
            : cx + 2;
      doc.text(val, tx, y2 + 3.6, { align });
      if (i < vals.length - 1) {
        doc.setDrawColor(232, 235, 240);
        doc.setLineWidth(0.1);
        doc.line(cx + colWidths[i], y2, cx + colWidths[i], y2 + rowH);
      }
      cx += colWidths[i];
    });

    setDrawRGB(COLOR_LINE);
    doc.setLineWidth(0.15);
    doc.line(margin, y2 + rowH, margin + contentWidth, y2 + rowH);
    y2 += rowH;
  });

  // Fila final de TOTALES (cuadra exactamente con Página 1)
  const tot = stmt.totalesAnexo;
  setFillRGB(COLOR_PRIMARY);
  doc.rect(margin, y2, contentWidth, 6.2, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);

  const totVals = [
    'TOTALES',
    tot.frecRealizadas.toString(),
    formatDailyMoneyUSD(tot.produccionBruta),
    formatDailyMoneyUSD(tot.egresosRuta),
    formatDailyMoneyUSD(tot.entregaCompania),
    formatDailyMoneyUSD(tot.entregaAyudante),
    formatDailyMoneyUSD(tot.totalEntregado),
    formatKmNumber(tot.kmRecorridos),
  ];

  let txPos = margin;
  totVals.forEach((val, i) => {
    const align = colAligns[i];
    const tx =
      align === 'right'
        ? txPos + colWidths[i] - 2.4
        : align === 'center'
          ? txPos + colWidths[i] / 2
          : txPos + 2;
    doc.text(val, tx, y2 + 4.2, { align });
    txPos += colWidths[i];
  });
  y2 += 7.5;

  if (frecCeroNotes.length > 0) {
    setFillRGB([254, 242, 242]);
    setDrawRGB(COLOR_ROSE);
    doc.setLineWidth(0.2);
    doc.roundedRect(margin, y2, contentWidth, 5.2, 1, 1, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.3);
    setTextRGB(COLOR_ROSE);
    doc.text(
      fitTextToWidth(
        doc,
        `(*) Revisión operativa — Producción > $0 y Km > 0 con 0 frecuencias: ${frecCeroNotes.join('; ')}`,
        contentWidth - 5
      ),
      margin + 2.5,
      y2 + 3.5
    );
    y2 += 6.5;
  } else {
    y2 += 1.5;
  }

  // Resumen de consistencia al pie del anexo
  setFillRGB(COLOR_BG_CARD);
  doc.roundedRect(margin, y2, contentWidth, 9.5, 1.5, 1.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  setTextRGB(COLOR_PRIMARY);
  doc.text('VERIFICACIÓN DE CONSISTENCIA ANEXO vs. RESUMEN EJECUTIVO (PÁGINA 1):', margin + 2.5, y2 + 4);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  setTextRGB(COLOR_DARK);
  doc.text(
    `Prod. Bruta: ${formatUSD(tot.produccionBruta)}  |  Egresos Ruta: ${formatUSD(tot.egresosRuta)}  |  Total Entregado: ${formatUSD(tot.totalEntregado)}  |  Utilidad Neta Socio: ${formatUSD(er.utilidadNetaFinal)}`,
    margin + 2.5,
    y2 + 7.7
  );

  // Espacio para firmas de conformidad en Página 2
  const sigLineY = Math.max(y2 + 25, pageHeight - 26);
  const sigW = (contentWidth - 24) / 2;

  setDrawRGB(COLOR_DARK);
  doc.setLineWidth(0.3);
  doc.line(margin + 4, sigLineY, margin + 4 + sigW, sigLineY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  setTextRGB(COLOR_DARK);
  doc.text('Socio Propietario', margin + 4 + sigW / 2, sigLineY + 4, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  setTextRGB(COLOR_MUTED);
  doc.text(`Unidad ${stmt.busId} • Conforme Liquidación Neta`, margin + 4 + sigW / 2, sigLineY + 7.5, {
    align: 'center',
  });

  const rightSigX = margin + contentWidth - 4 - sigW;
  setDrawRGB(COLOR_DARK);
  doc.line(rightSigX, sigLineY, rightSigX + sigW, sigLineY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  setTextRGB(COLOR_DARK);
  doc.text('Administración / Auditoría', rightSigX + sigW / 2, sigLineY + 4, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  setTextRGB(COLOR_MUTED);
  doc.text('Control Operativo y Conciliación', rightSigX + sigW / 2, sigLineY + 7.5, {
    align: 'center',
  });

  drawFooter(2, 2);

  return doc;
}

export async function generateOwnerIncomeStatementPDF(data: OwnerIncomeStatementData): Promise<void> {
  const doc = await buildOwnerIncomeStatementDocument(data);
  const cleanBus = data.busId.replace(/\s+/g, '-');
  const fileName = `Estado_Resultados_${cleanBus}_${data.monthStr}.pdf`;
  doc.save(fileName);
}
