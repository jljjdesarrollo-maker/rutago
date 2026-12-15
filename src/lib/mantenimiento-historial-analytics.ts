import {
  CATALOGO_MAESTRO_HINO_AK,
  type MantenimientoCatalogoItem,
} from './mantenimiento-catalogo';
import {
  extractMaintenanceCodesFromText,
  matchCodigoPorDescripcion,
} from './mantenimiento-estaciones';
import type { ParadaPagoRegistro } from './paradas-vt-storage';

export type PeriodoPresetHistorial = '1M' | '3M' | '6M' | 'PERSONALIZADO';

export interface LlantasParseResult {
  esLlanta: boolean;
  tipoTrabajo: 'COMPRA_CAMBIO' | 'SERVICIO_MENOR' | null;
  cantidad: number;
  condicion: 'NUEVA' | 'REENCAUCHE' | 'USADA' | 'MIXTA' | 'NO_ESPECIFICADA';
  eje: 'DELANTERO' | 'POSTERIOR' | 'AMBOS' | 'NO_ESPECIFICADO';
  labelResumen: string;
}

export interface TrabajoLegibleInfo {
  tituloTrabajo: string;
  subtituloTecnico: string;
  chipsItems: string[];
  codigosResueltos: string[];
  esArregloRuta: boolean;
  sistemaBadge: string;
  necesitaAclaracion: boolean;
  llantasInfo: LlantasParseResult;
}

export interface ComparativaDuracion {
  paradaId: string;
  kmDesdeAnterior?: number;
  diasDesdeAnterior?: number;
  porcentajeVidaUtil?: number;
  intervaloOficialKm?: number;
  alertaPrematura: boolean;
  motivoAlerta?: string;
  fechaAnterior?: string;
  kmAnterior?: number;
  tallerAnterior?: string;
  componenteComparado?: string;
}

export interface HojaDeVidaEvento {
  parada: ParadaPagoRegistro;
  trabajo: TrabajoLegibleInfo;
  comparativa?: ComparativaDuracion;
  costoAsignado: number;
  esFacturaCompartida: boolean;
}

export interface HojaDeVidaComponente {
  key: string;
  codigo?: string;
  nombre: string;
  grupo:
    | 'MOTOR'
    | 'FRENOS_RODAJE'
    | 'TRANSMISION'
    | 'ELECTRICO_AIRE'
    | 'LLANTAS'
    | 'RUTA_CORRECTIVO';
  grupoLabel: string;
  intervaloOficialKm?: number;
  eventosCount: number;
  costoTotalProrrateado: number;
  costoFacturasDirectas: number;
  ultimoEvento?: HojaDeVidaEvento;
  duracionPromedioKm?: number;
  alertasPrematurasCount: number;
  llantasCantidadTotal?: number;
  llantasNuevas?: number;
  llantasReencauches?: number;
  llantasUsadas?: number;
  llantasServiciosMenores?: number;
  eventos: HojaDeVidaEvento[];
}

export interface ResumenPeriodoHistorial {
  totalServicios: number;
  totalPreventivos: number;
  totalArreglosRuta: number;
  porcentajePreventivo: number;
  porcentajeRuta: number;
  totalInvertido: number;
  pagadoSocio: number;
  porPagarSocio: number;
  pagadoAyudante: number;
  trabajoChoferCount: number;
  kmInicio: number;
  kmFin: number;
  kmRecorridos: number;
  costoPorKm: number;
  llantasCompradasTotal: number;
  llantasNuevas: number;
  llantasReencauches: number;
  llantasUsadas: number;
  llantasServiciosMenores: number;
  zapatasCambios: {
    delIzq: number;
    delDer: number;
    postIzq: number;
    postDer: number;
    total: number;
  };
  alertasPrematurasCount: number;
  porAclararCount: number;
}

const CATALOGO_BY_CODE = new Map<string, MantenimientoCatalogoItem>(
  CATALOGO_MAESTRO_HINO_AK.map((item) => [item.codigo, item])
);

const SHORT_NAME_OVERRIDES: Record<string, string> = {
  'MNT-ACEITE-MOT': 'Aceite de Motor',
  'MNT-FILT-ACEITE': 'Filtro de Aceite',
  'MNT-FILT-TRAMPA': 'Filtro Trampa de Agua',
  'MNT-FILT-DIESEL-SEC': 'Filtro Combustible Sec.',
  'MNT-ENGRASE-CHASIS': 'Engrase de Chasis',
  'MNT-SOPLADO-AIRE': 'Soplado Filtro Aire',
  'MNT-LAVADO-MALLA-PASILLO': 'Lavado Malla Aire Pasillo',
  'MNT-MANGUERAS-ADMISION': 'Ajuste Mangueras Admisión',
  'MNT-AIRE-ACONDICIONADO': 'Mantenimiento A/C',
  'MNT-FILT-AIRE-SEC': 'Filtro Aire Pequeño',
  'MNT-ALINEACION-LLANTAS': 'Alineación y Chequeo Llantas',
  'MNT-VALVULAS-TOBERAS': 'Calibración Válvulas y Toberas',
  'MNT-BANDAS-MOTOR': 'Bandas del Motor',
  'MNT-TERMOSTATO-MOT': 'Termostato del Motor',
  'MNT-ROTACION-BATERIAS': 'Rotación Mensual de Baterías',
  'MNT-BATERIAS-PAR': 'Renovación Baterías (Par 24V)',
  'MNT-FILT-AIRE-GRANDE': 'Filtro Aire Grande',
  'MNT-BOCINAS-POST': 'Engrase Bocinas Posteriores',
  'MNT-BOCINAS-DEL': 'Engrase Bocinas Delanteras',
  'MNT-RACHES-FRENO': 'Calibración Raches de Freno',
  'MNT-ZAPATAS-POST-IZQ': 'Zapatas Post. Izquierda',
  'MNT-ZAPATAS-POST-DER': 'Zapatas Post. Derecha',
  'MNT-ZAPATAS-DEL-IZQ': 'Zapatas Del. Izquierda',
  'MNT-ZAPATAS-DEL-DER': 'Zapatas Del. Derecha',
  'MNT-ZAPATAS-POST': 'Zapatas Posteriores (Par)',
  'MNT-ZAPATAS-DEL': 'Zapatas Delanteras (Par)',
  'MNT-RADIADOR-COOLANT': 'Lavado Radiador y Refrigerante',
  'MNT-MUELLES-BUJES': 'Revisión Muelles y Bujes',
  'MNT-KIT-EMBRAGUE': 'Kit de Embrague',
  'MNT-ACEITE-CAJA': 'Aceite de Caja (Valvulina)',
  'MNT-ACEITE-CORONA': 'Aceite de Corona',
  'MNT-MNT-CAJA': 'Reparación Mayor de Caja',
  'MNT-BRONCES-SINCRONIZADOS': 'Bronces y Palillos de Caja',
  'MNT-MNT-CORONA': 'Mantenimiento de Corona',
  'MNT-CHAPAS-MOTOR': 'Metales de Motor (Biela/Bancada)',
};

export function getShortCatalogName(codigo: string): string {
  if (!codigo) return 'Mantenimiento';
  const upper = codigo.toUpperCase();
  if (SHORT_NAME_OVERRIDES[upper]) return SHORT_NAME_OVERRIDES[upper];
  const item = CATALOGO_BY_CODE.get(upper);
  if (item) return item.nombre;
  return upper.replace(/^MNT-/, '').replace(/-/g, ' ');
}

export function getParadaOdometer(p: ParadaPagoRegistro): number {
  const s = Number(p.odometroServicio);
  if (Number.isFinite(s) && s > 0) return Math.round(s);
  const k = Number(p.odometroKm);
  if (Number.isFinite(k) && k > 0) return Math.round(k);
  return 0;
}

export function isPagadorChoferReal(p: ParadaPagoRegistro): boolean {
  if (p.pagador === 'CHOFER') return true;
  if (p.pagador === 'SOCIO' || p.pagador === 'AYUDANTE') return false;
  const costo = Number(p.costoTotal) || 0;
  const desc = `${p.detalleTrabajo || ''} ${p.notas || ''}`.toLowerCase();
  const esGarantiaTaller =
    desc.includes('garant') ||
    desc.includes('revisión / garantía') ||
    desc.includes('revision / garantia');
  return costo === 0 && !esGarantiaTaller;
}

export function parseLlantasInfo(p: ParadaPagoRegistro): LlantasParseResult {
  const textoPiezas = (p.piezasRepuesto || [])
    .map((pz) => `${pz.descripcion || ''} ${pz.marca || ''}`)
    .join(' ');
  const fullText = [
    p.estacionNombre || '',
    p.detalleTrabajo || '',
    p.notas || '',
    (p.itemsRealizados || []).join(' '),
    textoPiezas,
  ]
    .join(' ')
    .trim();

  const lower = fullText.toLowerCase();

  const tagMatch = fullText.match(/\[LLANTAS:(\d+)\|([A-Z_]+)\|([A-Z_]+)\]/i);
  if (tagMatch) {
    const qty = Math.max(1, parseInt(tagMatch[1], 10) || 1);
    const tipoRaw = (tagMatch[2] || '').toUpperCase();
    const ejeRaw = (tagMatch[3] || '').toUpperCase();
    const condicion: LlantasParseResult['condicion'] =
      tipoRaw === 'REENCAUCHE'
        ? 'REENCAUCHE'
        : tipoRaw === 'USADA'
        ? 'USADA'
        : tipoRaw === 'NUEVA'
        ? 'NUEVA'
        : 'NO_ESPECIFICADA';
    const eje: LlantasParseResult['eje'] =
      ejeRaw === 'DELANTERO'
        ? 'DELANTERO'
        : ejeRaw === 'POSTERIOR'
        ? 'POSTERIOR'
        : ejeRaw === 'AMBOS'
        ? 'AMBOS'
        : 'NO_ESPECIFICADO';

    const condTxt =
      condicion === 'REENCAUCHE'
        ? qty === 1
          ? 'reencauche'
          : 'reencauches'
        : condicion === 'USADA'
        ? qty === 1
          ? 'llanta usada'
          : 'llantas usadas'
        : qty === 1
        ? 'llanta nueva'
        : 'llantas nuevas';
    const ejeTxt =
      eje === 'DELANTERO'
        ? 'eje delantero'
        : eje === 'POSTERIOR'
        ? 'eje posterior'
        : eje === 'AMBOS'
        ? 'ambos ejes'
        : '';

    return {
      esLlanta: true,
      tipoTrabajo: 'COMPRA_CAMBIO',
      cantidad: qty,
      condicion,
      eje,
      labelResumen: `${qty} ${condTxt}${ejeTxt ? ` (${ejeTxt})` : ''}`,
    };
  }

  const mencionaLlanta =
    (p.estacionId || '').toUpperCase().includes('LLANT') ||
    (p.estacionId || '').toUpperCase() === 'ALINEACION' ||
    /llanta|neum[aá]tic|reencauche|parchada|vulcaniz|enllantaje|alineaci/i.test(lower);

  if (!mencionaLlanta) {
    return {
      esLlanta: false,
      tipoTrabajo: null,
      cantidad: 0,
      condicion: 'NO_ESPECIFICADA',
      eje: 'NO_ESPECIFICADO',
      labelResumen: '',
    };
  }

  const esCompraOEnllante =
    /compra|cambio de \d*|nuev|reencauche|usad|par de llanta|\b\d+\s*(?:x\s*)?(?:llanta|neum[aá]tic|reencauche)/i.test(
      lower
    ) && !/alineaci[oó]n y chequeo/i.test(lower);

  const esServicioMenor =
    !esCompraOEnllante &&
    /parchad|vulcaniz|rotaci[oó]n|alineaci|balanceo|calibr|inflad|v[aá]lvula de aire|chequeo/i.test(lower);

  const eje: LlantasParseResult['eje'] =
    /ambos\s*ejes|delanter.*posterior|posterior.*delanter/i.test(lower)
      ? 'AMBOS'
      : /delanter|direccional/i.test(lower)
      ? 'DELANTERO'
      : /posterior|traser|tracci[oó]n/i.test(lower)
      ? 'POSTERIOR'
      : 'NO_ESPECIFICADO';

  if (esServicioMenor) {
    return {
      esLlanta: true,
      tipoTrabajo: 'SERVICIO_MENOR',
      cantidad: 0,
      condicion: 'NO_ESPECIFICADA',
      eje,
      labelResumen: /alineaci/i.test(lower)
        ? 'Alineación / balanceo'
        : /rotaci/i.test(lower)
        ? 'Rotación de llantas'
        : 'Parchada / vulcanizado',
    };
  }

  let cantidad = 1;
  const qtyNumMatch = lower.match(
    /\b(\d+)\s*(?:x\s*)?(?:llantas?|neum[aá]ticos?|reencauches?)\b/i
  );
  if (qtyNumMatch?.[1]) {
    const parsed = parseInt(qtyNumMatch[1], 10);
    if (parsed >= 1 && parsed <= 12) cantidad = parsed;
  } else if (/\b(?:par\s+de\s+llantas|dos\s+llantas|2\s+llantas)\b/i.test(lower)) {
    cantidad = 2;
  } else if (/\b(?:cuatro\s+llantas|4\s+llantas|juego\s+completo\s+posterior)\b/i.test(lower)) {
    cantidad = 4;
  }

  const hasNueva = /\bnuev[ao]s?\b/i.test(lower);
  const hasReencauche = /\breencauch/i.test(lower);
  const hasUsada = /\busad[ao]s?\b|\bmedio\s*uso\b/i.test(lower);

  let condicion: LlantasParseResult['condicion'] = 'NO_ESPECIFICADA';
  if (hasNueva && hasReencauche) condicion = 'MIXTA';
  else if (hasReencauche) condicion = 'REENCAUCHE';
  else if (hasUsada) condicion = 'USADA';
  else if (hasNueva) condicion = 'NUEVA';

  const condTxt =
    condicion === 'REENCAUCHE'
      ? cantidad === 1
        ? 'reencauche'
        : 'reencauches'
      : condicion === 'USADA'
      ? cantidad === 1
        ? 'llanta usada'
        : 'llantas usadas'
      : condicion === 'NUEVA'
      ? cantidad === 1
        ? 'llanta nueva'
        : 'llantas nuevas'
      : cantidad === 1
      ? 'llanta'
      : 'llantas';

  const ejeTxt =
    eje === 'DELANTERO'
      ? 'eje delantero'
      : eje === 'POSTERIOR'
      ? 'eje posterior'
      : eje === 'AMBOS'
      ? 'ambos ejes'
      : '';

  return {
    esLlanta: true,
    tipoTrabajo: 'COMPRA_CAMBIO',
    cantidad,
    condicion,
    eje,
    labelResumen: `${cantidad} ${condTxt}${ejeTxt ? ` (${ejeTxt})` : ''}`,
  };
}

export function resolveCatalogCodesForParada(p: ParadaPagoRegistro): string[] {
  const textoCombinado = [
    p.estacionNombre || '',
    p.detalleTrabajo || '',
    (p.itemsRealizados || []).join(' '),
    p.notas || '',
    (p.piezasRepuesto || []).map((pz) => pz.descripcion).join(' '),
  ].join(' ');

  const explicitCodes = new Set<string>();
  (p.codigosMantenimiento || []).forEach((c) => {
    if (c) explicitCodes.add(c.toUpperCase());
  });
  extractMaintenanceCodesFromText(textoCombinado).forEach((c) => explicitCodes.add(c));

  const lower = textoCombinado.toLowerCase();

  if (explicitCodes.has('MNT-ZAPATAS-DEL')) {
    explicitCodes.delete('MNT-ZAPATAS-DEL');
    const soloIzq = lower.includes('izquierd') && !lower.includes('derech');
    const soloDer = lower.includes('derech') && !lower.includes('izquierd');
    if (!soloDer) explicitCodes.add('MNT-ZAPATAS-DEL-IZQ');
    if (!soloIzq) explicitCodes.add('MNT-ZAPATAS-DEL-DER');
  }
  if (explicitCodes.has('MNT-ZAPATAS-POST')) {
    explicitCodes.delete('MNT-ZAPATAS-POST');
    const soloIzq = lower.includes('izquierd') && !lower.includes('derech');
    const soloDer = lower.includes('derech') && !lower.includes('izquierd');
    if (!soloDer) explicitCodes.add('MNT-ZAPATAS-POST-IZQ');
    if (!soloIzq) explicitCodes.add('MNT-ZAPATAS-POST-DER');
  }

  const validExplicit = Array.from(explicitCodes).filter((c) => CATALOGO_BY_CODE.has(c));
  if (validExplicit.length > 0) {
    return validExplicit;
  }

  const matched: string[] = [];
  for (const item of CATALOGO_MAESTRO_HINO_AK) {
    if (matchCodigoPorDescripcion(item.codigo, textoCombinado, [])) {
      matched.push(item.codigo);
    }
  }
  return matched;
}

function cleanTemplateString(raw: string): string {
  if (!raw) return '';
  let text = raw.trim();
  text = text.replace(/^\[HIST[ÓO]RICO RUTA LIQUIDADO(?:\s+\d{4}-\d{2}-\d{2})?\]\s*/i, '').trim();
  text = text.replace(/^Parada T[ée]cnica\s+[^:\[\n-]+(?::\s*|\s*-\s*)?/i, '').trim();
  text = text.replace(/^(?:Novedad\s*\/\s*Arreglo|Revisi[óo]n\s*\/\s*Garant[íi]a):\s*/i, '').trim();

  text = text.replace(/\[MNT-[A-Z0-9-,\s]+\]/gi, ' ');
  text = text.replace(/\[LLANTAS:[^\]]+\]/gi, ' ');
  text = text.replace(/\[Sin costo\s*\/\s*Chofer\]/gi, ' ');
  text = text.replace(/\[HIST[ÓO]RICO[^\]]+\]/gi, ' ');

  text = text.replace(/\(\s*Km\s*[\d.,]+\s*\)/gi, ' ');
  text = text.replace(
    /\s*-\s*(?:Cr[ée]dito Total Fiado Taller|Transferencia(?:\s+Total|\s+Parcial)?|Pagado en Ruta(?:\s+Ayudante)?|Efectivo(?:\s+Ayudante)?|Sin costo(?:\s*\/\s*Chofer)?).*$/i,
    ''
  );
  text = text.replace(/\s+-\s+(?:Taller|Lubricadora|Mec[áa]nica|Serviteca)\b.*$/i, '');

  text = text.replace(/\s{2,}/g, ' ').replace(/^[-:•,\s]+|[-:•,\s]+$/g, '').trim();
  return text;
}

export function formatTrabajoLegible(p: ParadaPagoRegistro): TrabajoLegibleInfo {
  const codigosResueltos = resolveCatalogCodesForParada(p);
  const llantasInfo = parseLlantasInfo(p);

  const estUpper = (p.estacionId || '').toUpperCase();
  const rawDesc = `${p.detalleTrabajo || ''} ${p.notas || ''}`.trim();
  const rawLower = rawDesc.toLowerCase();

  const esArregloRuta =
    estUpper.includes('ARREGLO') ||
    p.id.startsWith('PARADA-RETRO-gasto-arreglo-') ||
    p.id.startsWith('parada-arreglo-') ||
    rawLower.includes('novedad / arreglo') ||
    rawLower.includes('revisión / garantía') ||
    rawLower.includes('revision / garantia') ||
    rawLower.includes('arreglo extraordinario') ||
    (codigosResueltos.length === 0 && !llantasInfo.esLlanta && Boolean(rawDesc));

  const chipsSet = new Set<string>();
  codigosResueltos.forEach((c) => chipsSet.add(getShortCatalogName(c)));
  if (llantasInfo.esLlanta && llantasInfo.labelResumen) {
    chipsSet.add(llantasInfo.labelResumen);
  }
  if (chipsSet.size === 0 && Array.isArray(p.itemsRealizados)) {
    p.itemsRealizados.forEach((it) => {
      const cleaned = cleanTemplateString(it);
      if (cleaned) chipsSet.add(cleaned);
    });
  }
  const chipsItems = Array.from(chipsSet);

  const limpioDetalle = cleanTemplateString(p.detalleTrabajo || '');
  const limpioNotas = cleanTemplateString(p.notas || '');
  const esDescripcionGenerica =
    !limpioDetalle ||
    /^(?:gasto operativo sin descripci[óo]n|sin descripci[óo]n|mantenimiento general|parada t[ée]cnica|frenos,?\s*rodaje y suspensi[óo]n|lubricadora(?:\s*\(combo\))?|mantenimiento mayor|sistema de aire y admisi[óo]n|alineaci[óo]n y llantas)$/i.test(
      limpioDetalle
    );

  let tituloTrabajo = '';
  if (!esDescripcionGenerica && limpioDetalle.length >= 4) {
    tituloTrabajo = limpioDetalle;
  } else if (llantasInfo.esLlanta && llantasInfo.labelResumen) {
    tituloTrabajo =
      llantasInfo.tipoTrabajo === 'COMPRA_CAMBIO'
        ? `Cambio / Compra: ${llantasInfo.labelResumen}`
        : llantasInfo.labelResumen;
  } else if (chipsItems.length > 0) {
    tituloTrabajo =
      chipsItems.length <= 3
        ? chipsItems.join(' + ')
        : `${chipsItems.slice(0, 2).join(' + ')} (+${chipsItems.length - 2} trabajos)`;
  } else if (limpioNotas) {
    tituloTrabajo = limpioNotas;
  } else {
    tituloTrabajo = p.estacionNombre || 'Servicio de Mantenimiento';
  }

  const subParts: string[] = [];
  if (p.piezasRepuesto && p.piezasRepuesto.length > 0) {
    const piezasTxt = p.piezasRepuesto
      .slice(0, 3)
      .map((pz) =>
        `${pz.descripcion}${pz.marca && !pz.descripcion.includes(pz.marca) ? ` (${pz.marca})` : ''}`
      )
      .join(', ');
    if (piezasTxt && !tituloTrabajo.toLowerCase().includes(piezasTxt.toLowerCase())) {
      subParts.push(`Repuestos: ${piezasTxt}`);
    }
  }
  if (p.impresionesGenerales) {
    subParts.push(p.impresionesGenerales.trim());
  }

  let sistemaBadge = 'Preventivo General';
  if (esArregloRuta) {
    sistemaBadge = 'Arreglo en Ruta';
  } else if (llantasInfo.esLlanta) {
    sistemaBadge = 'Llantas y Rodaje';
  } else if (
    estUpper === 'LUBRICADORA' ||
    codigosResueltos.some((c) => ['MNT-ACEITE-MOT', 'MNT-FILT-ACEITE', 'MNT-FILT-TRAMPA', 'MNT-FILT-DIESEL-SEC'].includes(c))
  ) {
    sistemaBadge = 'Aceites y Filtros';
  } else if (
    estUpper === 'FRENOS_RUEDAS' ||
    estUpper === 'FRENOS_RODAJE' ||
    codigosResueltos.some((c) => c.includes('ZAPATA') || c.includes('BOCINA') || c.includes('RACHE') || c.includes('MUELLE'))
  ) {
    sistemaBadge = 'Frenos y Suspensión';
  } else if (
    estUpper === 'MNT_MAYOR' ||
    estUpper === 'MANTENIMIENTO_MAYOR' ||
    estUpper === 'MOTOR_MECANICO' ||
    codigosResueltos.some((c) => c.includes('CAJA') || c.includes('CORONA') || c.includes('EMBRAGUE') || c.includes('MOTOR') || c.includes('VALVULA'))
  ) {
    sistemaBadge = 'Motor y Transmisión';
  } else if (estUpper === 'ELECTROAUTO' || codigosResueltos.some((c) => c.includes('BATERIA'))) {
    sistemaBadge = 'Eléctrico 24V';
  }

  const necesitaAclaracion =
    (esDescripcionGenerica && codigosResueltos.length === 0 && !llantasInfo.esLlanta) ||
    (llantasInfo.esLlanta &&
      llantasInfo.tipoTrabajo === 'COMPRA_CAMBIO' &&
      llantasInfo.condicion === 'NO_ESPECIFICADA') ||
    (getParadaOdometer(p) === 0 && (Number(p.costoTotal) || 0) > 0);

  return {
    tituloTrabajo,
    subtituloTecnico: subParts.join(' · '),
    chipsItems,
    codigosResueltos,
    esArregloRuta,
    sistemaBadge,
    necesitaAclaracion,
    llantasInfo,
  };
}

function getDominioSimple(p: ParadaPagoRegistro, trabajo: TrabajoLegibleInfo): string {
  if (trabajo.llantasInfo.esLlanta && trabajo.llantasInfo.tipoTrabajo === 'COMPRA_CAMBIO') {
    return `LLANTAS_${trabajo.llantasInfo.eje}`;
  }
  const txt = `${trabajo.tituloTrabajo} ${p.estacionId}`.toLowerCase();
  if (/zapata|tambor|freno|enlainar|rache/.test(txt)) return 'FRENOS';
  if (/aceite|filtro|lubric|trampa/.test(txt)) return 'FLUIDOS';
  if (/bater|alternador|arrancador|foco|electr/.test(txt)) return 'ELECTRICO';
  if (/caja|corona|embrague|motor|radiador|termostato|muelle/.test(txt)) return 'MOTOR_TRANSMISION';
  return 'GENERAL';
}

export function calcularComparativasHistoricas(
  paradasBusCompleta: ParadaPagoRegistro[]
): Map<string, ComparativaDuracion> {
  const result = new Map<string, ComparativaDuracion>();
  if (!Array.isArray(paradasBusCompleta) || paradasBusCompleta.length === 0) {
    return result;
  }

  const ordenadas = paradasBusCompleta
    .filter((p) => p && p.estado !== 'ANULADO')
    .map((p) => ({
      parada: p,
      trabajo: formatTrabajoLegible(p),
      km: getParadaOdometer(p),
    }))
    .sort((a, b) => {
      const fCmp = (a.parada.fecha || '').localeCompare(b.parada.fecha || '');
      if (fCmp !== 0) return fCmp;
      if (a.km !== b.km) return a.km - b.km;
      return (a.parada.createdAt || '').localeCompare(b.parada.createdAt || '');
    });

  for (let i = 0; i < ordenadas.length; i++) {
    const curr = ordenadas[i];
    const currCodes = curr.trabajo.codigosResueltos;
    const currLlantas = curr.trabajo.llantasInfo;

    let matchPrev: (typeof ordenadas)[number] | null = null;
    let matchedCode: string | undefined;

    for (let j = i - 1; j >= 0; j--) {
      const cand = ordenadas[j];

      if (currCodes.length > 0 && cand.trabajo.codigosResueltos.length > 0) {
        const shared = currCodes.find((c) => cand.trabajo.codigosResueltos.includes(c));
        if (shared) {
          matchPrev = cand;
          matchedCode = shared;
          break;
        }
      }

      if (currLlantas.esLlanta && currLlantas.tipoTrabajo === 'COMPRA_CAMBIO') {
        const candLlantas = cand.trabajo.llantasInfo;
        if (candLlantas.esLlanta && candLlantas.tipoTrabajo === 'COMPRA_CAMBIO') {
          const ejesCompatibles =
            currLlantas.eje === 'NO_ESPECIFICADO' ||
            candLlantas.eje === 'NO_ESPECIFICADO' ||
            currLlantas.eje === candLlantas.eje ||
            currLlantas.eje === 'AMBOS' ||
            candLlantas.eje === 'AMBOS';
          if (ejesCompatibles) {
            matchPrev = cand;
            break;
          }
        }
      }

      if (currCodes.length === 0 && !currLlantas.esLlanta) {
        const domCurr = getDominioSimple(curr.parada, curr.trabajo);
        const domCand = getDominioSimple(cand.parada, cand.trabajo);
        if (domCurr === domCand && domCurr !== 'GENERAL') {
          const wordsCurr = curr.trabajo.tituloTrabajo
            .toLowerCase()
            .split(/[\s,+/_()-]+/)
            .filter((w) => w.length > 3);
          const candTxt = `${cand.trabajo.tituloTrabajo} ${cand.trabajo.subtituloTecnico}`.toLowerCase();
          if (wordsCurr.some((w) => candTxt.includes(w))) {
            matchPrev = cand;
            break;
          }
        }
      }
    }

    if (!matchPrev) {
      if (curr.parada.duracionKmAnterior !== undefined || curr.parada.alertaGarantia) {
        result.set(curr.parada.id, {
          paradaId: curr.parada.id,
          kmDesdeAnterior: curr.parada.duracionKmAnterior,
          diasDesdeAnterior: curr.parada.diasDesdeAnterior,
          alertaPrematura: Boolean(curr.parada.alertaGarantia),
          motivoAlerta: curr.parada.alertaGarantia ? 'Reincidencia en garantía' : undefined,
        });
      }
      continue;
    }

    const kmDesdeAnterior =
      curr.km > 0 && matchPrev.km > 0 && curr.km >= matchPrev.km
        ? curr.km - matchPrev.km
        : curr.parada.duracionKmAnterior;

    let diasDesdeAnterior = curr.parada.diasDesdeAnterior;
    if (curr.parada.fecha && matchPrev.parada.fecha) {
      const msAct = new Date(curr.parada.fecha).getTime();
      const msPrev = new Date(matchPrev.parada.fecha).getTime();
      if (!isNaN(msAct) && !isNaN(msPrev) && msAct >= msPrev) {
        diasDesdeAnterior = Math.round((msAct - msPrev) / (1000 * 60 * 60 * 24));
      }
    }

    const intervaloOficialKm = matchedCode
      ? CATALOGO_BY_CODE.get(matchedCode)?.intervaloKmOficial
      : currCodes.length === 1
      ? CATALOGO_BY_CODE.get(currCodes[0])?.intervaloKmOficial
      : undefined;

    const porcentajeVidaUtil =
      intervaloOficialKm && intervaloOficialKm > 0 && kmDesdeAnterior !== undefined && kmDesdeAnterior > 0
        ? Math.round((kmDesdeAnterior / intervaloOficialKm) * 100)
        : undefined;

    const alertaPorPorcentaje =
      porcentajeVidaUtil !== undefined && porcentajeVidaUtil > 0 && porcentajeVidaUtil < 60;
    const alertaPorDiasCortos =
      diasDesdeAnterior !== undefined &&
      diasDesdeAnterior < 30 &&
      (intervaloOficialKm === undefined || intervaloOficialKm >= 8000);
    const alertaPrematura =
      Boolean(curr.parada.alertaGarantia) || alertaPorPorcentaje || alertaPorDiasCortos;

    let motivoAlerta: string | undefined;
    if (alertaPorPorcentaje && porcentajeVidaUtil !== undefined) {
      motivoAlerta = `Cambió al ${porcentajeVidaUtil}% de su vida útil esperada (${kmDesdeAnterior?.toLocaleString()} / ${intervaloOficialKm?.toLocaleString()} km)`;
    } else if (alertaPorDiasCortos && diasDesdeAnterior !== undefined) {
      motivoAlerta = `Reincidencia prematura en ${diasDesdeAnterior} días`;
    } else if (curr.parada.alertaGarantia) {
      motivoAlerta = 'Alerta de garantía';
    }

    result.set(curr.parada.id, {
      paradaId: curr.parada.id,
      kmDesdeAnterior,
      diasDesdeAnterior,
      porcentajeVidaUtil,
      intervaloOficialKm,
      alertaPrematura,
      motivoAlerta,
      fechaAnterior: matchPrev.parada.fecha,
      kmAnterior: matchPrev.km > 0 ? matchPrev.km : undefined,
      tallerAnterior: matchPrev.parada.taller,
      componenteComparado: matchedCode ? getShortCatalogName(matchedCode) : undefined,
    });
  }

  return result;
}

function getGrupoComponente(
  item: MantenimientoCatalogoItem
): Pick<HojaDeVidaComponente, 'grupo' | 'grupoLabel'> {
  if (
    item.codigo.includes('ZAPATA') ||
    item.codigo.includes('BOCINA') ||
    item.codigo.includes('RACHE') ||
    item.codigo.includes('MUELLE') ||
    item.codigo === 'MNT-ENGRASE-CHASIS'
  ) {
    return { grupo: 'FRENOS_RODAJE', grupoLabel: 'Frenos, Rodaje y Chasis' };
  }
  if (
    item.codigo.includes('CAJA') ||
    item.codigo.includes('CORONA') ||
    item.codigo.includes('EMBRAGUE') ||
    item.codigo.includes('BRONCE')
  ) {
    return { grupo: 'TRANSMISION', grupoLabel: 'Caja, Embrague y Corona' };
  }
  if (
    item.codigo.includes('BATERIA') ||
    item.codigo.includes('AIRE-ACONDICIONADO') ||
    item.codigo.includes('MANGUERAS') ||
    item.codigo.includes('FILT-AIRE') ||
    item.codigo.includes('SOPLADO') ||
    item.codigo.includes('MALLA')
  ) {
    return { grupo: 'ELECTRICO_AIRE', grupoLabel: 'Eléctrico 24V, Aire y A/C' };
  }
  if (item.codigo === 'MNT-ALINEACION-LLANTAS') {
    return { grupo: 'LLANTAS', grupoLabel: 'Neumáticos y Alineación' };
  }
  return { grupo: 'MOTOR', grupoLabel: 'Motor, Aceites y Filtros' };
}

export function construirHojasDeVidaPorComponente(
  paradasPeriodo: ParadaPagoRegistro[],
  comparativas: Map<string, ComparativaDuracion>
): HojaDeVidaComponente[] {
  const map = new Map<string, HojaDeVidaComponente>();

  for (const item of CATALOGO_MAESTRO_HINO_AK) {
    const grp = getGrupoComponente(item);
    map.set(item.codigo, {
      key: item.codigo,
      codigo: item.codigo,
      nombre: getShortCatalogName(item.codigo),
      grupo: grp.grupo,
      grupoLabel: grp.grupoLabel,
      intervaloOficialKm: item.intervaloKmOficial,
      eventosCount: 0,
      costoTotalProrrateado: 0,
      costoFacturasDirectas: 0,
      alertasPrematurasCount: 0,
      eventos: [],
    });
  }

  map.set('COMP-LLANTAS', {
    key: 'COMP-LLANTAS',
    nombre: 'Llantas y Neumáticos (Compras / Reencauches / Parchadas)',
    grupo: 'LLANTAS',
    grupoLabel: 'Neumáticos y Alineación',
    eventosCount: 0,
    costoTotalProrrateado: 0,
    costoFacturasDirectas: 0,
    alertasPrematurasCount: 0,
    llantasCantidadTotal: 0,
    llantasNuevas: 0,
    llantasReencauches: 0,
    llantasUsadas: 0,
    llantasServiciosMenores: 0,
    eventos: [],
  });

  map.set('COMP-RUTA', {
    key: 'COMP-RUTA',
    nombre: 'Arreglos y Novedades en Ruta (Fuera de Catálogo)',
    grupo: 'RUTA_CORRECTIVO',
    grupoLabel: 'Trabajos en Ruta y Varios',
    eventosCount: 0,
    costoTotalProrrateado: 0,
    costoFacturasDirectas: 0,
    alertasPrematurasCount: 0,
    eventos: [],
  });

  const ordenadasDesc = [...paradasPeriodo]
    .filter((p) => p && p.estado !== 'ANULADO')
    .sort((a, b) => {
      const fCmp = (b.fecha || '').localeCompare(a.fecha || '');
      if (fCmp !== 0) return fCmp;
      return getParadaOdometer(b) - getParadaOdometer(a);
    });

  for (const p of ordenadasDesc) {
    const trabajo = formatTrabajoLegible(p);
    const comp = comparativas.get(p.id);
    const costo = Number(p.costoTotal) || 0;

    const targetKeys: string[] = [...trabajo.codigosResueltos];
    const tieneLlantaDirecta =
      trabajo.llantasInfo.esLlanta &&
      !targetKeys.every((k) => k === 'MNT-ALINEACION-LLANTAS' && trabajo.llantasInfo.tipoTrabajo === 'SERVICIO_MENOR');

    if (tieneLlantaDirecta && !targetKeys.includes('COMP-LLANTAS')) {
      if (!(trabajo.codigosResueltos.includes('MNT-ALINEACION-LLANTAS') && trabajo.llantasInfo.tipoTrabajo === 'SERVICIO_MENOR')) {
        targetKeys.push('COMP-LLANTAS');
      }
    }

    if (targetKeys.length === 0) {
      targetKeys.push('COMP-RUTA');
    }

    const divisor = Math.max(1, targetKeys.length);
    const costoProrrateado = Math.round((costo / divisor) * 100) / 100;
    const esCompartida = targetKeys.length > 1;

    for (const key of targetKeys) {
      const hoja = map.get(key);
      if (!hoja) continue;

      const ev: HojaDeVidaEvento = {
        parada: p,
        trabajo,
        comparativa: comp,
        costoAsignado: costoProrrateado,
        esFacturaCompartida: esCompartida,
      };

      hoja.eventos.push(ev);
      hoja.eventosCount += 1;
      hoja.costoTotalProrrateado = Math.round((hoja.costoTotalProrrateado + costoProrrateado) * 100) / 100;
      hoja.costoFacturasDirectas = Math.round((hoja.costoFacturasDirectas + costo) * 100) / 100;
      if (comp?.alertaPrematura) hoja.alertasPrematurasCount += 1;
      if (!hoja.ultimoEvento) hoja.ultimoEvento = ev;

      if (key === 'COMP-LLANTAS' && trabajo.llantasInfo.esLlanta) {
        if (trabajo.llantasInfo.tipoTrabajo === 'COMPRA_CAMBIO') {
          hoja.llantasCantidadTotal = (hoja.llantasCantidadTotal || 0) + trabajo.llantasInfo.cantidad;
          if (trabajo.llantasInfo.condicion === 'NUEVA') {
            hoja.llantasNuevas = (hoja.llantasNuevas || 0) + trabajo.llantasInfo.cantidad;
          } else if (trabajo.llantasInfo.condicion === 'REENCAUCHE') {
            hoja.llantasReencauches = (hoja.llantasReencauches || 0) + trabajo.llantasInfo.cantidad;
          } else if (trabajo.llantasInfo.condicion === 'USADA') {
            hoja.llantasUsadas = (hoja.llantasUsadas || 0) + trabajo.llantasInfo.cantidad;
          }
        } else if (trabajo.llantasInfo.tipoTrabajo === 'SERVICIO_MENOR') {
          hoja.llantasServiciosMenores = (hoja.llantasServiciosMenores || 0) + 1;
        }
      }
    }
  }

  const lista = Array.from(map.values()).map((hoja) => {
    const duracionesValidas = hoja.eventos
      .filter((e) => {
        if (hoja.key === 'COMP-LLANTAS' && e.trabajo.llantasInfo.tipoTrabajo === 'SERVICIO_MENOR') {
          return false;
        }
        return typeof e.comparativa?.kmDesdeAnterior === 'number' && (e.comparativa?.kmDesdeAnterior || 0) > 0;
      })
      .map((e) => e.comparativa!.kmDesdeAnterior!);

    if (duracionesValidas.length > 0) {
      const avg = duracionesValidas.reduce((s, n) => s + n, 0) / duracionesValidas.length;
      hoja.duracionPromedioKm = Math.round(avg);
    }
    return hoja;
  });

  return lista.sort((a, b) => {
    if ((a.eventosCount > 0) !== (b.eventosCount > 0)) {
      return a.eventosCount > 0 ? -1 : 1;
    }
    const fa = a.ultimoEvento?.parada.fecha || '';
    const fb = b.ultimoEvento?.parada.fecha || '';
    if (fa !== fb) return fb.localeCompare(fa);
    return a.nombre.localeCompare(b.nombre);
  });
}

export function resolverRangoPreset(
  preset: '1M' | '3M' | '6M',
  refDateIso?: string
): { desde: string; hasta: string } {
  const base = refDateIso ? new Date(`${refDateIso}T12:00:00`) : new Date();
  const hastaDate = isNaN(base.getTime()) ? new Date() : base;
  const hasta = hastaDate.toISOString().split('T')[0];

  const meses = preset === '1M' ? 1 : preset === '3M' ? 3 : 6;
  const desdeDate = new Date(hastaDate.getTime());
  desdeDate.setMonth(desdeDate.getMonth() - meses);
  const desde = desdeDate.toISOString().split('T')[0];
  return { desde, hasta };
}

export function validarRangoMaximo6Meses(
  desde: string,
  hasta: string
): { valido: boolean; dias: number; mensajeError?: string } {
  if (!desde || !hasta) {
    return { valido: false, dias: 0, mensajeError: 'Selecciona fecha inicial y final.' };
  }
  const d1 = new Date(`${desde}T00:00:00`);
  const d2 = new Date(`${hasta}T00:00:00`);
  if (isNaN(d1.getTime()) || isNaN(d2.getTime())) {
    return { valido: false, dias: 0, mensajeError: 'Formato de fecha inválido.' };
  }
  if (d1.getTime() > d2.getTime()) {
    return {
      valido: false,
      dias: 0,
      mensajeError: 'La fecha inicial no puede ser posterior a la fecha final.',
    };
  }
  const dias = Math.round((d2.getTime() - d1.getTime()) / (1000 * 60 * 60 * 24)) + 1;
  const limiteSeisMeses = new Date(d1.getTime());
  limiteSeisMeses.setMonth(limiteSeisMeses.getMonth() + 6);
  if (d2.getTime() > limiteSeisMeses.getTime() || dias > 185) {
    return {
      valido: false,
      dias,
      mensajeError: `El rango seleccionado (${dias} días) supera el límite máximo permitido de 6 meses.`,
    };
  }
  return { valido: true, dias };
}

export function filtrarParadasPorRangoFechas(
  paradas: ParadaPagoRegistro[],
  desde?: string,
  hasta?: string
): ParadaPagoRegistro[] {
  return paradas
    .filter((p) => {
      if (!p || p.estado === 'ANULADO') return false;
      const f = p.fecha || '';
      if (desde && f && f < desde) return false;
      if (hasta && f && f > hasta) return false;
      return true;
    })
    .sort((a, b) => {
      const fCmp = (b.fecha || '').localeCompare(a.fecha || '');
      if (fCmp !== 0) return fCmp;
      return getParadaOdometer(b) - getParadaOdometer(a);
    });
}

export function calcularResumenPeriodoHistorial(
  paradasPeriodo: ParadaPagoRegistro[],
  comparativas: Map<string, ComparativaDuracion>
): ResumenPeriodoHistorial {
  let totalInvertido = 0;
  let pagadoSocio = 0;
  let porPagarSocio = 0;
  let pagadoAyudante = 0;
  let trabajoChoferCount = 0;
  let totalPreventivos = 0;
  let totalArreglosRuta = 0;

  let llantasCompradasTotal = 0;
  let llantasNuevas = 0;
  let llantasReencauches = 0;
  let llantasUsadas = 0;
  let llantasServiciosMenores = 0;

  let zDelIzq = 0;
  let zDelDer = 0;
  let zPostIzq = 0;
  let zPostDer = 0;

  let alertasPrematurasCount = 0;
  let porAclararCount = 0;
  let kmInicio = Infinity;
  let kmFin = 0;

  for (const p of paradasPeriodo) {
    const costo = Number(p.costoTotal) || 0;
    totalInvertido += costo;

    if (isPagadorChoferReal(p)) {
      trabajoChoferCount++;
    } else if (p.pagador === 'AYUDANTE') {
      pagadoAyudante += costo;
    } else {
      const saldo = Number(p.socioSaldoPendiente) || 0;
      const cubierto = saldo > 0 ? Math.max(0, costo - saldo) : costo;
      pagadoSocio += cubierto;
      porPagarSocio += saldo;
    }

    const km = getParadaOdometer(p);
    if (km > 0) {
      if (km < kmInicio) kmInicio = km;
      if (km > kmFin) kmFin = km;
    }

    const trabajo = formatTrabajoLegible(p);
    if (trabajo.esArregloRuta) totalArreglosRuta++;
    else totalPreventivos++;
    if (trabajo.necesitaAclaracion) porAclararCount++;

    const comp = comparativas.get(p.id);
    if (comp?.alertaPrematura) alertasPrematurasCount++;

    if (trabajo.llantasInfo.esLlanta) {
      if (trabajo.llantasInfo.tipoTrabajo === 'COMPRA_CAMBIO') {
        llantasCompradasTotal += trabajo.llantasInfo.cantidad;
        if (trabajo.llantasInfo.condicion === 'NUEVA') llantasNuevas += trabajo.llantasInfo.cantidad;
        else if (trabajo.llantasInfo.condicion === 'REENCAUCHE') llantasReencauches += trabajo.llantasInfo.cantidad;
        else if (trabajo.llantasInfo.condicion === 'USADA') llantasUsadas += trabajo.llantasInfo.cantidad;
      } else if (trabajo.llantasInfo.tipoTrabajo === 'SERVICIO_MENOR') {
        llantasServiciosMenores++;
      }
    }

    if (trabajo.codigosResueltos.includes('MNT-ZAPATAS-DEL-IZQ')) zDelIzq++;
    if (trabajo.codigosResueltos.includes('MNT-ZAPATAS-DEL-DER')) zDelDer++;
    if (trabajo.codigosResueltos.includes('MNT-ZAPATAS-POST-IZQ')) zPostIzq++;
    if (trabajo.codigosResueltos.includes('MNT-ZAPATAS-POST-DER')) zPostDer++;
  }

  const totalServicios = paradasPeriodo.length;
  const porcentajePreventivo =
    totalServicios > 0 ? Math.round((totalPreventivos / totalServicios) * 100) : 0;
  const porcentajeRuta = totalServicios > 0 ? 100 - porcentajePreventivo : 0;

  const kmInicioFinal = kmInicio === Infinity ? 0 : kmInicio;
  const kmRecorridos = kmFin > kmInicioFinal && kmInicioFinal > 0 ? kmFin - kmInicioFinal : 0;
  const costoPorKm = kmRecorridos > 0 ? Math.round((totalInvertido / kmRecorridos) * 1000) / 1000 : 0;

  return {
    totalServicios,
    totalPreventivos,
    totalArreglosRuta,
    porcentajePreventivo,
    porcentajeRuta,
    totalInvertido: Math.round(totalInvertido * 100) / 100,
    pagadoSocio: Math.round(pagadoSocio * 100) / 100,
    porPagarSocio: Math.round(porPagarSocio * 100) / 100,
    pagadoAyudante: Math.round(pagadoAyudante * 100) / 100,
    trabajoChoferCount,
    kmInicio: kmInicioFinal,
    kmFin,
    kmRecorridos,
    costoPorKm,
    llantasCompradasTotal,
    llantasNuevas,
    llantasReencauches,
    llantasUsadas,
    llantasServiciosMenores,
    zapatasCambios: {
      delIzq: zDelIzq,
      delDer: zDelDer,
      postIzq: zPostIzq,
      postDer: zPostDer,
      total: zDelIzq + zDelDer + zPostIzq + zPostDer,
    },
    alertasPrematurasCount,
    porAclararCount,
  };
}
