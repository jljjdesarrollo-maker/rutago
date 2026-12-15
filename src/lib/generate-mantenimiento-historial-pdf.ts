import type { ParadaPagoRegistro } from './paradas-vt-storage';
import {
  calcularComparativasHistoricas,
  calcularResumenPeriodoHistorial,
  construirHojasDeVidaPorComponente,
  formatTrabajoLegible,
  getParadaOdometer,
  isPagadorChoferReal,
  type HojaDeVidaComponente,
  type ResumenPeriodoHistorial,
} from './mantenimiento-historial-analytics';

export interface MantenimientoPdfParams {
  busDisco: string;
  busPlaca?: string;
  desde: string;
  hasta: string;
  presetLabel: string;
  modo: 'COMPLETO' | 'ITEM';
  paradasPeriodo: ParadaPagoRegistro[];
  paradasCompletaBus: ParadaPagoRegistro[];
  itemFiltro?: HojaDeVidaComponente;
  alcanceTexto?: string;
}

export interface MantenimientoPdfComponentRow {
  nombre: string;
  grupo: string;
  veces: number;
  ultimaFecha: string;
  ultimoKm: number;
  duracionPromedioTexto: string;
  alertas: number;
  costoProrrateado: number;
}

export interface MantenimientoPdfChronoRow {
  fecha: string;
  odometroTexto: string;
  tituloTrabajo: string;
  chipsTexto: string;
  duracionTexto: string;
  alertaPrematura: boolean;
  tallerYFactura: string;
  pagadorTexto: string;
  costoTexto: string;
}

export interface MantenimientoPdfModel {
  titulo: string;
  subtitulo: string;
  busLabel: string;
  periodoTexto: string;
  generadoTexto: string;
  modo: 'COMPLETO' | 'ITEM';
  resumen: ResumenPeriodoHistorial;
  zapatasResumen: {
    delIzq: number;
    delDer: number;
    postIzq: number;
    postDer: number;
    total: number;
  };
  componentesResumen: MantenimientoPdfComponentRow[];
  cronologia: MantenimientoPdfChronoRow[];
}

function formatDateDisplay(iso: string): string {
  if (!iso || !iso.includes('-')) return iso || '-';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function sanitizePdfText(text: string): string {
  if (!text) return '';
  return text
    .replace(/\[MNT-[A-Z0-9-]+\]/gi, '')
    .replace(/\[LLANTAS:[^\]]+\]/gi, '')
    .replace(/[^\x20-\x7E\u00C0-\u017F]/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function buildMantenimientoPdfModel(params: MantenimientoPdfParams): MantenimientoPdfModel {
  const comparativas = calcularComparativasHistoricas(params.paradasCompletaBus);

  const paradasObjetivo =
    params.modo === 'ITEM' && params.itemFiltro
      ? params.itemFiltro.eventos.map((e) => e.parada)
      : params.paradasPeriodo;

  const resumen = calcularResumenPeriodoHistorial(paradasObjetivo, comparativas);
  const hojas = construirHojasDeVidaPorComponente(paradasObjetivo, comparativas);
  const hojasActivas = hojas.filter((h) => h.eventosCount > 0);

  const componentesResumen: MantenimientoPdfComponentRow[] = hojasActivas.map((h) => {
    const ult = h.ultimoEvento;
    const ultKm = ult ? getParadaOdometer(ult.parada) : 0;
    let durTxt = 'Primer registro';
    if (h.duracionPromedioKm && h.duracionPromedioKm > 0) {
      durTxt = `${h.duracionPromedioKm.toLocaleString()} km prom.`;
    } else if (ult?.comparativa?.diasDesdeAnterior !== undefined) {
      durTxt = `${ult.comparativa.diasDesdeAnterior} días`;
    }
    return {
      nombre: sanitizePdfText(h.nombre),
      grupo: sanitizePdfText(h.grupoLabel),
      veces: h.eventosCount,
      ultimaFecha: ult?.parada.fecha ? formatDateDisplay(ult.parada.fecha) : '-',
      ultimoKm: ultKm,
      duracionPromedioTexto: durTxt,
      alertas: h.alertasPrematurasCount,
      costoProrrateado: h.costoTotalProrrateado,
    };
  });

  const ordenadasCrono = [...paradasObjetivo]
    .filter((p) => p && p.estado !== 'ANULADO')
    .sort((a, b) => {
      const fCmp = (a.fecha || '').localeCompare(b.fecha || '');
      if (fCmp !== 0) return fCmp;
      return getParadaOdometer(a) - getParadaOdometer(b);
    });

  const cronologia: MantenimientoPdfChronoRow[] = ordenadasCrono.map((p) => {
    const trabajo = formatTrabajoLegible(p);
    const comp = comparativas.get(p.id);
    const km = getParadaOdometer(p);

    let duracionTexto = 'Sin referencia previa';
    if (comp) {
      const parts: string[] = [];
      if (comp.kmDesdeAnterior !== undefined && comp.kmDesdeAnterior > 0) {
        parts.push(`+${comp.kmDesdeAnterior.toLocaleString()} km`);
      }
      if (comp.diasDesdeAnterior !== undefined) {
        parts.push(`${comp.diasDesdeAnterior} d`);
      }
      if (comp.porcentajeVidaUtil !== undefined) {
        parts.push(`(${comp.porcentajeVidaUtil}% vida)`);
      }
      if (parts.length > 0) {
        duracionTexto = `${comp.alertaPrematura ? 'ALERTA: ' : ''}${parts.join(' / ')}`;
      } else if (comp.alertaPrematura) {
        duracionTexto = 'ALERTA GARANTÍA';
      }
    }

    const pagadorTexto = isPagadorChoferReal(p)
      ? 'Chofer'
      : p.pagador === 'AYUDANTE'
      ? 'Ayudante'
      : p.socioModalidad === 'CREDITO_FIADO'
      ? 'Socio (Fiado)'
      : p.socioModalidad === 'TRANSFERENCIA_PARCIAL'
      ? 'Socio (Parcial)'
      : 'Socio';

    const tallerParts = [p.taller || 'Taller Particular'];
    if (p.factura) tallerParts.push(`Fac: ${p.factura}`);

    const chips = trabajo.chipsItems
      .map((c) => sanitizePdfText(c))
      .filter((c) => c.length > 0);

    return {
      fecha: formatDateDisplay(p.fecha || ''),
      odometroTexto: km > 0 ? `${km.toLocaleString()} km` : 'Sin Km',
      tituloTrabajo: sanitizePdfText(trabajo.tituloTrabajo),
      chipsTexto: sanitizePdfText(
        [
          trabajo.esArregloRuta ? '[En Ruta]' : `[${trabajo.sistemaBadge}]`,
          chips.length > 0 ? chips.join(', ') : '',
          trabajo.subtituloTecnico || '',
        ]
          .filter(Boolean)
          .join(' · ')
      ),
      duracionTexto,
      alertaPrematura: Boolean(comp?.alertaPrematura),
      tallerYFactura: sanitizePdfText(tallerParts.join(' · ')),
      pagadorTexto,
      costoTexto: `$${(Number(p.costoTotal) || 0).toFixed(2)}`,
    };
  });

  const busLabel = `Unidad ${params.busDisco}${params.busPlaca ? ` (${params.busPlaca})` : ''}`;
  const titulo =
    params.modo === 'ITEM' && params.itemFiltro
      ? `HOJA DE VIDA: ${sanitizePdfText(params.itemFiltro.nombre).toUpperCase()}`
      : 'REPORTE DE MANTENIMIENTOS Y TRABAJOS EN RUTA';

  const subtitulo = `${busLabel} · ${params.presetLabel}${params.alcanceTexto ? ` · ${params.alcanceTexto}` : ''}`;

  return {
    titulo,
    subtitulo: sanitizePdfText(subtitulo),
    busLabel,
    periodoTexto: `${formatDateDisplay(params.desde)} al ${formatDateDisplay(params.hasta)}`,
    generadoTexto: new Date().toLocaleString('es-EC', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }),
    modo: params.modo,
    resumen,
    zapatasResumen: resumen.zapatasCambios,
    componentesResumen,
    cronologia,
  };
}

export async function generateMantenimientoHistorialPDF(params: MantenimientoPdfParams): Promise<MantenimientoPdfModel> {
  const model = buildMantenimientoPdfModel(params);
  const { default: jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 12;
  const contentWidth = pageWidth - margin * 2;

  const COLOR_BRAND: [number, number, number] = [5, 50, 37];
  const COLOR_DARK: [number, number, number] = [15, 23, 42];
  const COLOR_MUTED: [number, number, number] = [100, 116, 139];
  const COLOR_BORDER: [number, number, number] = [226, 232, 240];
  const COLOR_BG_SOFT: [number, number, number] = [248, 250, 252];
  const COLOR_ROSE: [number, number, number] = [190, 18, 60];
  const COLOR_AMBER: [number, number, number] = [180, 83, 9];

  const drawHeader = (esPrimeraPagina: boolean) => {
    doc.setFillColor(COLOR_BRAND[0], COLOR_BRAND[1], COLOR_BRAND[2]);
    doc.rect(0, 0, pageWidth, esPrimeraPagina ? 26 : 16, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(esPrimeraPagina ? 13 : 10);
    doc.text(model.titulo, margin, esPrimeraPagina ? 11 : 10.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    if (esPrimeraPagina) {
      doc.text(`${model.subtitulo}  |  Periodo: ${model.periodoTexto}`, margin, 18.5);
      doc.setFontSize(7.5);
      doc.text(`RutaGo v3.61.92  |  Generado: ${model.generadoTexto}`, pageWidth - margin, 22.5, {
        align: 'right',
      });
    } else {
      doc.text(`${model.busLabel}  |  ${model.periodoTexto}`, pageWidth - margin, 10.5, {
        align: 'right',
      });
    }
  };

  drawHeader(true);
  let y = 32;

  const kpiGap = 3;
  const kpiWidth = (contentWidth - kpiGap * 3) / 4;
  const kpis = [
    {
      label: 'TOTAL INVERTIDO',
      value: `$${model.resumen.totalInvertido.toFixed(2)}`,
      sub: `${model.resumen.totalServicios} trabajos`,
    },
    {
      label: 'RECORRIDO PERIODO',
      value: model.resumen.kmRecorridos > 0 ? `${model.resumen.kmRecorridos.toLocaleString()} km` : 'Sin delta Km',
      sub: model.resumen.costoPorKm > 0 ? `$${model.resumen.costoPorKm.toFixed(3)} / km` : 'Registrar odometros',
    },
    {
      label: 'PREVENTIVO VS RUTA',
      value: `${model.resumen.porcentajePreventivo}% / ${model.resumen.porcentajeRuta}%`,
      sub: `${model.resumen.totalPreventivos} prev · ${model.resumen.totalArreglosRuta} ruta`,
    },
    {
      label: 'ALERTAS PREMATURAS',
      value: `${model.resumen.alertasPrematurasCount}`,
      sub: model.resumen.alertasPrematurasCount > 0 ? 'Revisar garantia / taller' : 'Desgaste normal',
      alert: model.resumen.alertasPrematurasCount > 0,
    },
  ];

  kpis.forEach((k, idx) => {
    const x = margin + idx * (kpiWidth + kpiGap);
    doc.setFillColor(COLOR_BG_SOFT[0], COLOR_BG_SOFT[1], COLOR_BG_SOFT[2]);
    doc.setDrawColor(COLOR_BORDER[0], COLOR_BORDER[1], COLOR_BORDER[2]);
    doc.roundedRect(x, y, kpiWidth, 18, 2, 2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(COLOR_MUTED[0], COLOR_MUTED[1], COLOR_MUTED[2]);
    doc.text(k.label, x + 2.5, y + 4.5);

    doc.setFontSize(10.5);
    const kpiValueColor = k.alert ? COLOR_ROSE : COLOR_DARK;
    doc.setTextColor(kpiValueColor[0], kpiValueColor[1], kpiValueColor[2]);
    doc.text(k.value, x + 2.5, y + 11);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(COLOR_MUTED[0], COLOR_MUTED[1], COLOR_MUTED[2]);
    doc.text(k.sub, x + 2.5, y + 15.5);
  });

  y += 23;

  const colW = (contentWidth - 4) / 2;

  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(COLOR_BORDER[0], COLOR_BORDER[1], COLOR_BORDER[2]);
  doc.roundedRect(margin, y, colW, 24, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(COLOR_DARK[0], COLOR_DARK[1], COLOR_DARK[2]);
  doc.text('DESGLOSE POR PAGADOR', margin + 3, y + 5.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(`Socio cubierto: $${model.resumen.pagadoSocio.toFixed(2)}`, margin + 3, y + 11);
  doc.text(`Saldo por pagar (Fiado): $${model.resumen.porPagarSocio.toFixed(2)}`, margin + 3, y + 15.5);
  doc.text(
    `Ayudante ruta: $${model.resumen.pagadoAyudante.toFixed(2)}  |  Chofer ($0): ${model.resumen.trabajoChoferCount} reg.`,
    margin + 3,
    y + 20
  );

  const rightX = margin + colW + 4;
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(rightX, y, colW, 24, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(COLOR_DARK[0], COLOR_DARK[1], COLOR_DARK[2]);
  doc.text('CONTEO DE LLANTAS Y ZAPATAS (4 RUEDAS)', rightX + 3, y + 5.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(
    `Llantas compradas: ${model.resumen.llantasCompradasTotal} (Nva: ${model.resumen.llantasNuevas} · Reenc: ${model.resumen.llantasReencauches} · Parch/Alineac: ${model.resumen.llantasServiciosMenores})`,
    rightX + 3,
    y + 11,
    { maxWidth: colW - 6 }
  );
  doc.text(
    `Zapatas Del: Izq (${model.zapatasResumen.delIzq}) / Der (${model.zapatasResumen.delDer})`,
    rightX + 3,
    y + 16.5
  );
  doc.text(
    `Zapatas Post: Izq (${model.zapatasResumen.postIzq}) / Der (${model.zapatasResumen.postDer})`,
    rightX + 3,
    y + 21
  );

  y += 30;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(COLOR_DARK[0], COLOR_DARK[1], COLOR_DARK[2]);
  doc.text('RESUMEN POR ITEM / COMPONENTE Y DURACION', margin, y);
  y += 4;

  const compCols = [margin, margin + 68, margin + 84, margin + 106, margin + 130, margin + 164];
  doc.setFillColor(COLOR_BRAND[0], COLOR_BRAND[1], COLOR_BRAND[2]);
  doc.rect(margin, y, contentWidth, 6.5, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.text('Componente / Sistema', compCols[0] + 2, y + 4.4);
  doc.text('Veces', compCols[1] + 2, y + 4.4);
  doc.text('Ultimo', compCols[2] + 2, y + 4.4);
  doc.text('Odometro', compCols[3] + 2, y + 4.4);
  doc.text('Duracion Prom.', compCols[4] + 2, y + 4.4);
  doc.text('Costo Prorr.', pageWidth - margin - 2, y + 4.4, { align: 'right' });
  y += 6.5;

  if (model.componentesResumen.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(COLOR_MUTED[0], COLOR_MUTED[1], COLOR_MUTED[2]);
    doc.text('No hay movimientos registrados en este rango de fechas.', margin + 2, y + 6);
    y += 10;
  } else {
    const maxComponentesPag1 = 22;
    const subset = model.componentesResumen.slice(0, maxComponentesPag1);
    subset.forEach((c, idx) => {
      if (y > pageHeight - 20) {
        doc.addPage();
        drawHeader(false);
        y = 22;
      }
      if (idx % 2 === 1) {
        doc.setFillColor(COLOR_BG_SOFT[0], COLOR_BG_SOFT[1], COLOR_BG_SOFT[2]);
        doc.rect(margin, y, contentWidth, 6, 'F');
      }
      doc.setDrawColor(COLOR_BORDER[0], COLOR_BORDER[1], COLOR_BORDER[2]);
      doc.line(margin, y + 6, pageWidth - margin, y + 6);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.3);
      doc.setTextColor(COLOR_DARK[0], COLOR_DARK[1], COLOR_DARK[2]);
      const nombreClip = c.nombre.length > 38 ? `${c.nombre.slice(0, 36)}..` : c.nombre;
      doc.text(nombreClip, compCols[0] + 2, y + 4.2);

      doc.setFont('helvetica', 'normal');
      doc.text(`${c.veces}`, compCols[1] + 4, y + 4.2);
      doc.text(c.ultimaFecha, compCols[2] + 2, y + 4.2);
      doc.text(c.ultimoKm > 0 ? `${c.ultimoKm.toLocaleString()}` : '-', compCols[3] + 2, y + 4.2);
      const durColor = c.alertas > 0 ? COLOR_ROSE : COLOR_DARK;
      doc.setTextColor(durColor[0], durColor[1], durColor[2]);
      doc.text(
        `${c.duracionPromedioTexto}${c.alertas > 0 ? ` (${c.alertas}!)` : ''}`,
        compCols[4] + 2,
        y + 4.2
      );
      doc.setTextColor(COLOR_DARK[0], COLOR_DARK[1], COLOR_DARK[2]);
      doc.text(`$${c.costoProrrateado.toFixed(2)}`, pageWidth - margin - 2, y + 4.2, {
        align: 'right',
      });
      y += 6;
    });
  }

  doc.addPage();
  drawHeader(false);
  y = 22;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(COLOR_DARK[0], COLOR_DARK[1], COLOR_DARK[2]);
  doc.text(
    `BITACORA CRONOLOGICA COMPLETA (${model.cronologia.length} REGISTROS)`,
    margin,
    y
  );
  y += 4;

  const drawChronoTableHeader = () => {
    doc.setFillColor(COLOR_BRAND[0], COLOR_BRAND[1], COLOR_BRAND[2]);
    doc.rect(margin, y, contentWidth, 6.5, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.text('Fecha / Km', margin + 2, y + 4.4);
    doc.text('Trabajo Realizado y Detalle', margin + 28, y + 4.4);
    doc.text('Duracion vs Ant.', margin + 114, y + 4.4);
    doc.text('Taller / Pago', margin + 148, y + 4.4);
    doc.text('Monto', pageWidth - margin - 2, y + 4.4, { align: 'right' });
    y += 6.5;
  };

  drawChronoTableHeader();

  if (model.cronologia.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(COLOR_MUTED[0], COLOR_MUTED[1], COLOR_MUTED[2]);
    doc.text('No se encontraron trabajos registrados en este período.', margin + 2, y + 7);
  } else {
    model.cronologia.forEach((row, idx) => {
      const titleLines = doc.splitTextToSize(row.tituloTrabajo, 82) as string[];
      const subLines = row.chipsTexto ? (doc.splitTextToSize(row.chipsTexto, 82) as string[]) : [];
      const durLines = doc.splitTextToSize(row.duracionTexto, 31) as string[];
      const tallerLines = doc.splitTextToSize(`${row.tallerYFactura} (${row.pagadorTexto})`, 32) as string[];

      const maxLines = Math.max(2, titleLines.length + Math.min(2, subLines.length), durLines.length, tallerLines.length);
      const rowHeight = Math.max(10, maxLines * 3.7 + 3);

      if (y + rowHeight > pageHeight - 14) {
        doc.addPage();
        drawHeader(false);
        y = 22;
        drawChronoTableHeader();
      }

      if (idx % 2 === 1) {
        doc.setFillColor(COLOR_BG_SOFT[0], COLOR_BG_SOFT[1], COLOR_BG_SOFT[2]);
        doc.rect(margin, y, contentWidth, rowHeight, 'F');
      }
      doc.setDrawColor(COLOR_BORDER[0], COLOR_BORDER[1], COLOR_BORDER[2]);
      doc.line(margin, y + rowHeight, pageWidth - margin, y + rowHeight);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(COLOR_DARK[0], COLOR_DARK[1], COLOR_DARK[2]);
      doc.text(row.fecha, margin + 2, y + 4.2);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(COLOR_MUTED[0], COLOR_MUTED[1], COLOR_MUTED[2]);
      doc.text(row.odometroTexto, margin + 2, y + 8);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.4);
      doc.setTextColor(COLOR_DARK[0], COLOR_DARK[1], COLOR_DARK[2]);
      titleLines.slice(0, 3).forEach((ln, li) => {
        doc.text(ln, margin + 28, y + 4.2 + li * 3.6);
      });
      const subStartY = y + 4.2 + Math.min(3, titleLines.length) * 3.6;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.6);
      doc.setTextColor(COLOR_MUTED[0], COLOR_MUTED[1], COLOR_MUTED[2]);
      subLines.slice(0, 2).forEach((ln, li) => {
        doc.text(ln, margin + 28, subStartY + li * 3.4);
      });

      doc.setFont('helvetica', row.alertaPrematura ? 'bold' : 'normal');
      doc.setFontSize(6.9);
      const rowDurColor = row.alertaPrematura ? COLOR_ROSE : COLOR_DARK;
      doc.setTextColor(rowDurColor[0], rowDurColor[1], rowDurColor[2]);
      durLines.slice(0, 3).forEach((ln, li) => {
        doc.text(ln, margin + 114, y + 4.2 + li * 3.5);
      });

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(COLOR_DARK[0], COLOR_DARK[1], COLOR_DARK[2]);
      tallerLines.slice(0, 3).forEach((ln, li) => {
        doc.text(ln, margin + 148, y + 4.2 + li * 3.5);
      });

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      const rowCostColor = row.pagadorTexto.includes('Fiado') ? COLOR_AMBER : COLOR_DARK;
      doc.setTextColor(rowCostColor[0], rowCostColor[1], rowCostColor[2]);
      doc.text(row.costoTexto, pageWidth - margin - 2, y + 4.5, { align: 'right' });

      y += rowHeight;
    });
  }

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(COLOR_MUTED[0], COLOR_MUTED[1], COLOR_MUTED[2]);
    doc.text(
      `RutaGo · Historial Técnico Unidad ${params.busDisco} · Página ${p} de ${totalPages}`,
      pageWidth / 2,
      pageHeight - 6,
      { align: 'center' }
    );
  }

  const safeModo = params.modo === 'ITEM' ? 'item' : 'completo';
  const fileName = `mantenimiento_bus${params.busDisco}_${safeModo}_${params.desde}_a_${params.hasta}.pdf`;
  doc.save(fileName);
  return model;
}
