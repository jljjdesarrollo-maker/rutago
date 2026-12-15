/**
 * Almacenamiento y Gestión de Pagos de Paradas de Taller y Arrastre de Saldos de VT (Fases 3 y 4)
 * Separa roles: Chofer (reset mecánico), Ayudante (dinero y arqueo), Socio (contabilidad patrimonial).
 */

import {
  deleteOwnerExpense,
  deleteOwnerExpenseFromApi,
  clearAllParadaExpensesFromApi,
  recordDeletedExpenseId,
  getDeletedExpenseIds,
} from './owner-expenses-storage';
import type { PiezaRepuestoItem } from '../types/expenses';
import { extractMaintenanceCodesFromText, extractServiceOdometerFromText } from './mantenimiento-estaciones';
import { getCalibracionParaFecha } from './odometro-calibracion-quincena';

export type ParadaPagador = 'AYUDANTE' | 'SOCIO' | 'CHOFER';
export type SocioModalidadPago = 'TRANSFERENCIA_TOTAL' | 'TRANSFERENCIA_PARCIAL' | 'CREDITO_FIADO';

export interface ParadaPagoRegistro {
  id: string;
  busId: string;
  disco: string;
  fecha: string; // YYYY-MM-DD
  estacionId: string;
  estacionNombre: string;
  taller: string;
  factura?: string;
  odometroKm: number; // Odómetro del servicio realizado (ej: 892491)
  odometroServicio?: number; // Odómetro específico al momento del cambio físico (ej. 892491)
  odometroActualBus?: number; // Odómetro del tablero en el momento del registro (ej. 893485)
  esRetroactivo?: boolean; // Indicador de servicio regularizado de fecha/km anterior
  kmRodadosDesdeServicio?: number; // Kilómetros transcurridos desde el servicio (odometroActualBus - odometroServicio)
  costoTotal: number;
  pagador: ParadaPagador;
  montoCubiertoAyudante?: number;
  descontadoEnVT?: boolean;
  socioModalidad?: SocioModalidadPago;
  socioMontoTransferido?: number;
  socioSaldoPendiente?: number;
  ownerExpenseId?: string;
  detalleTrabajo?: string; // Descripción precisa del trabajo o repuestos (ej. "Enlainar paquete delantero derecho y cambio de arandelas")
  notas?: string; // Notas o comentarios adicionales del taller
  itemsRealizados?: string[]; // Nombres de ítems realizados (ej. ["Aceite Motor", "Filtro Aceite"])
  codigosMantenimiento?: string[]; // Códigos de catálogo involucrados (ej. ["MNT-01", "MNT-02"])
  createdAt: string;

  // Auditoría y Anulación Segura (Soft Delete v3.60.28)
  estado?: 'ACTIVO' | 'ANULADO';
  anuladoAt?: string;
  anuladoPor?: string;
  motivoAnulacion?: string;

  // Detalles Técnicos de Mantenimiento y Repuestos (v3.61.79)
  impresionesGenerales?: string;
  piezasRepuesto?: PiezaRepuestoItem[];
  costoManoObra?: number;
  duracionKmAnterior?: number;
  diasDesdeAnterior?: number;
  alertaGarantia?: boolean;
}

export type { PiezaRepuestoItem };

export interface ResultadoDurabilidadRepuesto {
  duracionKm?: number;
  dias?: number;
  alertaGarantia?: boolean;
  ultimoServicio?: ParadaPagoRegistro;
  mensajeEvaluacion?: string;
}

/**
 * Calcula automáticamente la vida útil y duración transcurrida (Delta Km y Días)
 * entre el servicio actual y la última intervención previa sobre el mismo componente o sistema.
 */
type DominioMecanico = 'LLANTAS' | 'FRENOS' | 'ACEITES_FILTROS' | 'ELECTRICO' | 'MOTOR_CAJA' | 'GENERAL';

function detectarDominioMecanico(textoLower: string): DominioMecanico {
  if (/llanta|neum[aá]tic|reencauche|parchada|vulcaniz|alineaci/.test(textoLower)) {
    return 'LLANTAS';
  }
  if (/zapata|tambor|enlainar|rache|freno|bocina/.test(textoLower)) {
    return 'FRENOS';
  }
  if (/aceite|filtro|trampa|lubricador|valvulina|engrase/.test(textoLower)) {
    return 'ACEITES_FILTROS';
  }
  if (/bater[ií]a|alternador|arrancador|foco|fusible|el[eé]ctric|terminal|aire acondicionado/.test(textoLower)) {
    return 'ELECTRICO';
  }
  if (/selector|embrague|caja|corona|motor|turbo|escape|cruceta|muelle|biela|bancada|termostato|radiador/.test(textoLower)) {
    return 'MOTOR_CAJA';
  }
  return 'GENERAL';
}

export function calcularDurabilidadRepuesto(
  busId: string,
  componenteODescripcion: string,
  odometroActual: number,
  fechaActual: string
): ResultadoDurabilidadRepuesto {
  if (!busId || !componenteODescripcion || odometroActual <= 0) {
    return {};
  }
  const paradas = getParadasPagoByBus(busId);
  const descLower = componenteODescripcion.toLowerCase().trim();
  const dominioActual = detectarDominioMecanico(descLower);

  // Extraer palabras clave relevantes (filtrando palabras comunes y de ubicación genérica)
  const stopwords = new Set([
    'lado',
    'para',
    'costado',
    'cambio',
    'arreglo',
    'nuevo',
    'nueva',
    'usado',
    'usada',
    'bocines',
    'revisión',
    'revision',
    'taller',
    'buje',
    'compra',
    'parte',
    'posterior',
    'posteriores',
    'delantero',
    'delanteros',
    'delantera',
    'trasero',
    'traseros',
    'trasera',
    'izquierdo',
    'izquierda',
    'derecho',
    'derecha',
    'emergencia',
    'china',
    'nacional',
    'original',
    'alterno',
    'alternativo',
    'repuesto',
    'pieza',
    'servicio',
    'mantenimiento',
  ]);
  const keywords = descLower
    .split(/[\s,+/_()-]+/)
    .filter((k) => k.length > 3 && !stopwords.has(k));

  const fechaActMs = new Date(fechaActual).getTime();

  // Buscar servicios previos válidos con odómetro menor y dominio compatible
  const paradasPrevias = paradas
    .filter((p) => {
      if (p.estado === 'ANULADO') return false;
      const kmP = p.odometroServicio || p.odometroKm || 0;
      if (kmP >= odometroActual) return false;

      const pDesc = (
        (p.detalleTrabajo || '') +
        ' ' +
        (p.estacionNombre || '') +
        ' ' +
        (p.itemsRealizados || []).join(' ') +
        ' ' +
        (p.impresionesGenerales || '') +
        ' ' +
        (p.piezasRepuesto?.map((pz) => pz.descripcion).join(' ') || '')
      ).toLowerCase();

      const dominioPrev = detectarDominioMecanico(pDesc);
      if (dominioActual !== 'GENERAL' && dominioPrev !== 'GENERAL' && dominioActual !== dominioPrev) {
        return false;
      }

      if (pDesc.includes(descLower)) return true;
      if (keywords.length > 0 && keywords.some((k) => pDesc.includes(k))) return true;
      return false;
    })
    .sort((a, b) => {
      const kmB = b.odometroServicio || b.odometroKm || 0;
      const kmA = a.odometroServicio || a.odometroKm || 0;
      return kmB - kmA;
    });

  if (paradasPrevias.length === 0) {
    return {};
  }

  const prev = paradasPrevias[0];
  const kmPrev = prev.odometroServicio || prev.odometroKm || 0;
  const deltaKm = Math.max(0, odometroActual - kmPrev);

  let dias: number | undefined;
  if (prev.fecha) {
    const fechaPrevMs = new Date(prev.fecha).getTime();
    if (!isNaN(fechaPrevMs) && !isNaN(fechaActMs) && fechaActMs >= fechaPrevMs) {
      dias = Math.round((fechaActMs - fechaPrevMs) / (1000 * 60 * 60 * 24));
    }
  }

  // Alerta de garantía: reincidencia prematura en menos de 30 días o menos de 4,000 km
  const alertaGarantia = (dias !== undefined && dias < 30) || (deltaKm > 0 && deltaKm < 4000);

  let mensajeEvaluacion = `Duró ${deltaKm.toLocaleString()} km${dias !== undefined ? ` (${dias} días)` : ''}`;
  if (alertaGarantia) {
    mensajeEvaluacion += ' • ⚠️ Alerta de Garantía (reincidencia prematura)';
  }

  return {
    duracionKm: deltaKm,
    dias,
    alertaGarantia,
    ultimoServicio: prev,
    mensajeEvaluacion,
  };
}

export interface ResultadoCalculoRegularizacion {
  kmRodados: number;
  kmRestantes: number;
  porcentajeRestante: number;
  esVencido: boolean;
  esInvalido: boolean;
  mensajeError?: string;
  advertencia?: string;
}

export interface DeficitArrastradoVT {
  busId: string;
  amount: number;
  fechaOrigen: string;
  descripcion: string;
  tallerOrigen?: string;
  createdAt: string;
}

const STORAGE_PARADAS_KEY = 'rg_paradas_pago_v1';
const STORAGE_DELETED_PARADAS_KEY = 'rg_paradas_pago_deleted_ids_v1';
const STORAGE_DEFICIT_PREFIX = 'rg_deficit_arrastre_vt_';

export function getDeletedParadaIds(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = localStorage.getItem(STORAGE_DELETED_PARADAS_KEY);
    return raw ? new Set(JSON.parse(raw)) : new Set();
  } catch {
    return new Set();
  }
}

export function recordDeletedParadaId(id: string): void {
  if (typeof window === 'undefined') return;
  try {
    const ids = getDeletedParadaIds();
    ids.add(id);
    localStorage.setItem(STORAGE_DELETED_PARADAS_KEY, JSON.stringify(Array.from(ids)));
  } catch (err) {
    console.warn('Error guardando tombstone de parada eliminada:', err);
  }
}

/**
 * Lector y sincronizador de compatibilidad retroactiva:
 * Proyecta e importa gastos de taller/mantenimiento previamente asentados en OwnerExpenses
 * hacia el Historial de Paradas Técnicas (rg_paradas_pago_v1), permitiendo auditarlos,
 * visualizarlos y anularlos en cascada limpia con el botón papelera [ 🗑️ ].
 */
/**
 * Resuelve el odómetro histórico real de un gasto de mantenimiento sin contaminarlo
 * con el odómetro actual del bus cuando el comprobante no trae "(Km ...)" escrito.
 */
export function extractLlantasPiezasFromText(text: string): PiezaRepuestoItem[] {
  if (!text) return [];
  const regex = /\[LLANTAS:(\d+)\|([A-Z_]+)\|([A-Z_]+)\]/gi;
  const piezas: PiezaRepuestoItem[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const qty = Math.max(1, parseInt(match[1], 10) || 1);
    const tipo = (match[2] || 'NUEVA').toUpperCase();
    const eje = (match[3] || 'GENERAL').toUpperCase();
    const tipoLabel =
      tipo === 'REENCAUCHE'
        ? 'Reencauche'
        : tipo === 'USADA'
        ? 'Llanta usada'
        : 'Llanta nueva';
    const ejeLabel =
      eje === 'DELANTERO'
        ? 'Eje Delantero'
        : eje === 'POSTERIOR'
        ? 'Eje Posterior'
        : eje === 'AMBOS'
        ? 'Ambos Ejes'
        : 'Sin eje';
    piezas.push({
      descripcion: `${qty}x ${tipoLabel} (${ejeLabel})`,
      esOriginal: tipo === 'NUEVA',
      marca: tipoLabel,
    });
  }
  return piezas;
}

export function resolveHistoricalOdometerForExpense(
  exp: { busId?: string; expenseDate?: string; description?: string; notes?: string; comprobanteRef?: string } | null | undefined,
  fallbackBusId?: string,
  kmPorFecha?: Record<string, number>
): number {
  if (!exp) return 0;
  const textoBuscarKm = `${exp.notes || ''} ${exp.description || ''} ${exp.comprobanteRef || ''}`;
  const kmTexto = extractServiceOdometerFromText(textoBuscarKm);
  if (kmTexto > 0 && !isNaN(kmTexto)) return kmTexto;

  const fecha = (exp.expenseDate || '').trim();
  if (fecha && kmPorFecha && typeof kmPorFecha[fecha] === 'number' && kmPorFecha[fecha] > 0) {
    return Math.round(kmPorFecha[fecha]);
  }

  const targetBus = exp.busId || fallbackBusId || 'BUS-01';
  if (fecha && (targetBus === 'BUS-01' || targetBus === '01')) {
    const cal = getCalibracionParaFecha(fecha);
    if (cal && cal.kmLlegada > 0) {
      return cal.kmLlegada;
    }
  }

  return 0;
}

/**
 * Repara paradas retroactivas (PARADA-RETRO-*) previamente cacheadas que hayan heredado
 * erróneamente el odómetro actual del bus en lugar del kilometraje real de su fecha histórica.
 */
export function sanearParadasRetroactivasContaminadas(
  busId?: string,
  kmActualBus?: number,
  kmPorFecha?: Record<string, number>
): number {
  if (typeof window === 'undefined') return 0;
  try {
    const rawParadas = localStorage.getItem(STORAGE_PARADAS_KEY);
    if (!rawParadas) return 0;
    const paradasList: ParadaPagoRegistro[] = JSON.parse(rawParadas);
    if (!Array.isArray(paradasList) || paradasList.length === 0) return 0;

    let expensesById = new Map<string, any>();
    try {
      const rawExp = localStorage.getItem('rutago_owner_expenses_v1');
      if (rawExp) {
        const allExp = JSON.parse(rawExp);
        if (Array.isArray(allExp)) {
          allExp.forEach((e: any) => {
            if (e?.id) expensesById.set(e.id, e);
          });
        }
      }
    } catch {}

    const todayIso = new Date().toISOString().split('T')[0];
    let healed = 0;

    const updated = paradasList.map((p) => {
      if (!p || !p.id || !p.id.startsWith('PARADA-RETRO-')) return p;
      if (busId && p.busId && p.busId !== busId) return p;

      const targetBus = p.busId || busId || 'BUS-01';
      let lastKm = typeof kmActualBus === 'number' && kmActualBus > 0 ? kmActualBus : 0;
      if (lastKm === 0) {
        try {
          const rawOdo = localStorage.getItem(`rg_last_km_${targetBus}`);
          if (rawOdo) lastKm = parseInt(rawOdo, 10) || 0;
        } catch {}
      }

      const expId = p.ownerExpenseId || p.id.replace('PARADA-RETRO-', '');
      const exp = expensesById.get(expId);
      const textoBase = exp
        ? `${exp.notes || ''} ${exp.description || ''} ${exp.comprobanteRef || ''}`
        : (p.detalleTrabajo || '');
      const kmTexto = extractServiceOdometerFromText(textoBase);
      const kmReal = kmTexto > 0
        ? kmTexto
        : resolveHistoricalOdometerForExpense(
            exp || { busId: targetBus, expenseDate: p.fecha, description: p.detalleTrabajo },
            targetBus,
            kmPorFecha
          );

      const currentKmParada = Number(p.odometroServicio || p.odometroKm || 0);
      const esFechaPasada = Boolean(p.fecha && p.fecha < todayIso);
      const coincideKmActualBus = lastKm > 0 && currentKmParada === lastKm && esFechaPasada;
      const difiereDeKmReal = kmReal > 0 && currentKmParada !== kmReal && (coincideKmActualBus || kmTexto > 0 || Math.abs(currentKmParada - kmReal) > 500);

      if (coincideKmActualBus || difiereDeKmReal) {
        healed++;
        return {
          ...p,
          odometroKm: kmReal,
          odometroServicio: kmReal > 0 ? kmReal : undefined,
        };
      }
      return p;
    });

    if (healed > 0) {
      localStorage.setItem(STORAGE_PARADAS_KEY, JSON.stringify(updated));
      window.dispatchEvent(
        new CustomEvent('rg_paradas_pago_updated', { detail: { busId, healedCount: healed } })
      );
    }
    return healed;
  } catch (err) {
    console.warn('Aviso al sanear paradas retroactivas:', err);
    return 0;
  }
}

export function syncRetroactiveParadasFromExpenses(busId?: string, kmPorFecha?: Record<string, number>): number {
  if (typeof window === 'undefined') return 0;
  try {
    const rawParadas = localStorage.getItem(STORAGE_PARADAS_KEY);
    const paradasList: ParadaPagoRegistro[] = rawParadas ? JSON.parse(rawParadas) : [];

    // Conjunto de IDs ya vinculados o eliminados
    const existingExpenseIds = new Set<string>();
    const existingParadaIds = new Set<string>();
    paradasList.forEach((p) => {
      existingParadaIds.add(p.id);
      if (p.ownerExpenseId) existingExpenseIds.add(p.ownerExpenseId);
    });

    const deletedParadaIds = getDeletedParadaIds();
    const deletedExpenseIds = getDeletedExpenseIds();

    // Leer los gastos del socio
    sanearParadasRetroactivasContaminadas(busId, undefined, kmPorFecha);
    const rawExpenses = localStorage.getItem('rutago_owner_expenses_v1');
    if (!rawExpenses) return 0;
    const allExpenses: any[] = JSON.parse(rawExpenses);

    // Muestras precargadas históricas de meses anteriores a excluir
    const sampleIds = new Set([
      'EXP-AUG-01',
      'EXP-AUG-02',
      'EXP-AUG-03',
      'EXP-AUG-04',
      'EXP-SEP-01',
      'EXP-SEP-02',
      'EXP-SEP-03',
      'EXP-SEP-04',
    ]);

    const categoriasTaller = new Set([
      'ACEITES_FILTROS',
      'FRENOS_RODAJE',
      'MOTOR_CAJA_CORONA',
      'LLANTAS',
      'ELECTRICO',
    ]);

    let agregados = 0;

    for (const exp of allExpenses) {
      if (!exp || !exp.id) continue;
      if (busId && exp.busId && exp.busId !== busId) continue;
      if (existingExpenseIds.has(exp.id)) continue;
      if (deletedExpenseIds.has(exp.id)) continue;
      if (sampleIds.has(exp.id)) continue;

      const generatedParadaId = `PARADA-RETRO-${exp.id}`;
      if (
        existingParadaIds.has(generatedParadaId) ||
        deletedParadaIds.has(generatedParadaId) ||
        deletedParadaIds.has(exp.id) ||
        deletedExpenseIds.has(exp.id)
      ) {
        continue;
      }

      // Evaluar si es un gasto de mantenimiento / taller
      const esPrefijoTaller =
        exp.id.startsWith('gasto-lubricadora-') ||
        exp.id.startsWith('gasto-arreglo-') ||
        exp.id.startsWith('parada-arreglo-') ||
        exp.id.startsWith('gasto-mnt-') ||
        exp.id.startsWith('parada-chofer-') ||
        exp.id.startsWith('EXP-PARADA-') ||
        exp.id.startsWith('EXP-COMBO-') ||
        exp.id.startsWith('EXP-ESTACION-') ||
        exp.id.startsWith('EXP-MNT-') ||
        exp.id.startsWith('EXP-ARREGLO-');

      const esCategoriaMantenimiento = categoriasTaller.has(exp.category);

      const desc = (exp.description || '').toLowerCase();
      const notas = (exp.notes || '').toLowerCase();
      const prov = (exp.provider || '').toLowerCase();

      const tienePalabrasClave =
        desc.includes('lubricador') ||
        desc.includes('aceite') ||
        desc.includes('filtro') ||
        desc.includes('trampa') ||
        desc.includes('diésel') ||
        desc.includes('diesel') ||
        desc.includes('freno') ||
        desc.includes('zapata') ||
        desc.includes('bocina') ||
        desc.includes('muelle') ||
        desc.includes('embrague') ||
        desc.includes('caja') ||
        desc.includes('corona') ||
        desc.includes('engrase') ||
        desc.includes('alineaci') ||
        desc.includes('llanta') ||
        desc.includes('taller') ||
        desc.includes('fosa') ||
        desc.includes('combo') ||
        desc.includes('novedad') ||
        desc.includes('arreglo') ||
        desc.includes('revisión') ||
        desc.includes('revision') ||
        desc.includes('garantía') ||
        desc.includes('garantia') ||
        desc.includes('enlainar') ||
        desc.includes('soldadura') ||
        desc.includes('cruceta') ||
        desc.includes('fusible') ||
        desc.includes('foco') ||
        desc.includes('terminal') ||
        desc.includes('parchada') ||
        desc.includes('mano de obra') ||
        desc.includes('chofer') ||
        desc.includes('conductor') ||
        prov.includes('lubricador') ||
        prov.includes('taller') ||
        prov.includes('mecánic') ||
        prov.includes('mecanic') ||
        prov.includes('chofer');

      if (!esPrefijoTaller && !esCategoriaMantenimiento && !tienePalabrasClave) {
        continue;
      }

      // Deducir estación precisa
      let estacionId = 'LUBRICADORA';
      let estacionNombre = 'Lubricadora (Combo)';

      if (
        exp.id.startsWith('gasto-arreglo-') ||
        exp.id.startsWith('parada-arreglo-') ||
        exp.id.startsWith('EXP-ARREGLO-') ||
        desc.includes('novedad / arreglo') ||
        desc.includes('revisión / garantía') ||
        desc.includes('revision / garantia') ||
        desc.includes('arreglo extraordinario') ||
        desc.includes('enlainar') ||
        desc.includes('soldadura') ||
        desc.includes('cruceta') ||
        desc.includes('fusible') ||
        desc.includes('foco') ||
        desc.includes('terminales') ||
        desc.includes('parchada')
      ) {
        estacionId = 'ARREGLO_EXTRAORDINARIO';
        estacionNombre = 'Arreglo / Novedad Extraordinaria';
      } else if (
        desc.includes('radiador') ||
        desc.includes('coolant') ||
        desc.includes('enfriamiento') ||
        desc.includes('intercooler') ||
        prov.includes('radiador')
      ) {
        estacionId = 'RADIADOR';
        estacionNombre = 'Radiador y Sistema de Enfriamiento';
      } else if (
        exp.category === 'FRENOS_RODAJE' ||
        desc.includes('freno') ||
        desc.includes('zapata') ||
        desc.includes('bocina') ||
        desc.includes('muelle')
      ) {
        estacionId = 'FRENOS_RODAJE';
        estacionNombre =
          desc.includes('4 rueda') || desc.includes('combo')
            ? 'Combo 4 Ruedas (Frenos y Rodaje)'
            : 'Frenos y Rodaje';
      } else if (
        desc.includes('aire') ||
        desc.includes('tobera') ||
        desc.includes('admisión') ||
        desc.includes('admision')
      ) {
        estacionId = 'SISTEMA_AIRE';
        estacionNombre = 'Sistema de Aire y Admisión';
      } else if (exp.category === 'LLANTAS' || desc.includes('llanta') || desc.includes('alineaci')) {
        estacionId = 'LLANTERA';
        estacionNombre = 'Alineación y Llantas';
      } else if (
        exp.category === 'MOTOR_CAJA_CORONA' ||
        desc.includes('caja') ||
        desc.includes('corona') ||
        desc.includes('embrague') ||
        (desc.includes('motor') && !desc.includes('aceite'))
      ) {
        estacionId = 'MANTENIMIENTO_MAYOR';
        estacionNombre = 'Mantenimiento Mayor';
      } else if (
        desc.includes('aceite') ||
        desc.includes('lubricador') ||
        desc.includes('filtro') ||
        desc.includes('trampa')
      ) {
        estacionId = 'LUBRICADORA';
        estacionNombre = 'Lubricadora (Combo)';
      }

      // Deducir Odómetro y códigos técnicos reales desde descripción/notas
      const textoBuscarKm = `${exp.notes || ''} ${exp.description || ''} ${exp.comprobanteRef || ''}`;
      const codigosMantenimiento = extractMaintenanceCodesFromText(textoBuscarKm);
      const odoKm = resolveHistoricalOdometerForExpense(exp, busId, kmPorFecha);

      // Deducir pagador y modalidades sin absorber garantías de taller ($0) ni arreglos pagados por Ayudante/Socio
      const esHistoricoRutaLiquidado =
        desc.includes('[histórico ruta liquidado') ||
        desc.includes('[historico ruta liquidado') ||
        exp.descontadoEnRuta === true;

      const esDeChofer =
        exp.origenPago === 'CHOFER' ||
        exp.id.startsWith('parada-chofer-') ||
        (exp.origenPago !== 'SOCIO_DIRECTO' &&
          exp.origenPago !== 'AYUDANTE_RUTA' &&
          !esHistoricoRutaLiquidado &&
          (desc.includes('[sin costo / chofer]') ||
            desc.includes('mano de obra propia') ||
            ((desc.includes('chofer') || desc.includes('conductor')) && !desc.includes('revisión / garantía') && !desc.includes('revision / garantia')) ||
            (Number(exp.totalAmount) === 0 && Number(exp.paidAmount) === 0 && !desc.includes('garant') && !desc.includes('taller'))));

      const esPagadoPorAyudante =
        !esDeChofer &&
        (exp.origenPago === 'AYUDANTE_RUTA' ||
          esHistoricoRutaLiquidado ||
          (exp.paymentMethod === 'EFECTIVO' &&
            (desc.includes('ayudante') || desc.includes('ruta') || notas.includes('ayudante'))));

      const pagador: ParadaPagador = esDeChofer ? 'CHOFER' : (esPagadoPorAyudante ? 'AYUDANTE' : 'SOCIO');

      const total = Number(exp.totalAmount) || 0;
      const pagado = Number(exp.paidAmount) || 0;
      const saldo =
        Number(exp.pendingBalance) >= 0 ? Number(exp.pendingBalance) : Math.max(0, total - pagado);

      let socioModalidad: SocioModalidadPago = 'TRANSFERENCIA_TOTAL';
      if (saldo > 0) {
        socioModalidad = pagado > 0 ? 'TRANSFERENCIA_PARCIAL' : 'CREDITO_FIADO';
      }

      const disco = (exp.busId || 'BUS-01').replace(/^BUS-0?/, '') || '01';

      // Extraer detalle legible del trabajo realizado desde descripción o notas
      const detalleTrabajo = exp.description || exp.notes || undefined;

      const nuevaParada: ParadaPagoRegistro = {
        id: generatedParadaId,
        busId: exp.busId || busId || 'BUS-01',
        disco,
        fecha: exp.expenseDate || new Date().toISOString().split('T')[0],
        estacionId,
        estacionNombre,
        taller: exp.provider || 'Taller Particular',
        factura: exp.comprobanteRef
          ? exp.comprobanteRef.replace(/^(?:Fac|Nota|Ticket):\s*/i, '').trim()
          : undefined,
        odometroKm: odoKm || 0,
        odometroServicio: odoKm || undefined,
        codigosMantenimiento: codigosMantenimiento.length > 0 ? codigosMantenimiento : undefined,
        costoTotal: total,
        pagador,
        montoCubiertoAyudante: pagador === 'AYUDANTE' ? pagado : 0,
        descontadoEnVT: false,
        socioModalidad: pagador === 'SOCIO' ? socioModalidad : undefined,
        socioMontoTransferido: pagador === 'SOCIO' ? pagado : undefined,
        socioSaldoPendiente: pagador === 'SOCIO' ? saldo : undefined,
        ownerExpenseId: exp.id,
        detalleTrabajo,
        impresionesGenerales: exp.impresionesGenerales,
        piezasRepuesto: Array.isArray(exp.piezasRepuesto) && exp.piezasRepuesto.length > 0 ? exp.piezasRepuesto : extractLlantasPiezasFromText(textoBuscarKm),
        costoManoObra: exp.costoManoObra,
        duracionKmAnterior: exp.duracionKmAnterior,
        diasDesdeAnterior: exp.diasDesdeAnterior,
        alertaGarantia: exp.alertaGarantia,
        createdAt: exp.createdAt || new Date().toISOString(),
      };

      paradasList.unshift(nuevaParada);
      existingExpenseIds.add(exp.id);
      existingParadaIds.add(generatedParadaId);
      agregados++;
    }

    if (agregados > 0) {
      localStorage.setItem(STORAGE_PARADAS_KEY, JSON.stringify(paradasList));
      window.dispatchEvent(
        new CustomEvent('rg_paradas_pago_updated', { detail: { busId, retroSyncCount: agregados } })
      );
    }

    return agregados;
  } catch (err) {
    console.error('Error en syncRetroactiveParadasFromExpenses:', err);
    return 0;
  }
}

/**
 * FASE 1: Realiza el cálculo matemático en tiempo real del desgaste y vida restante
 * para servicios realizados en fecha o kilometraje anterior al tablero actual del bus.
 */
export function calcularDesgasteRegularizacion(
  odometroActualBus: number,
  odometroServicio: number,
  intervaloKm: number = 5000
): ResultadoCalculoRegularizacion {
  if (isNaN(odometroServicio) || odometroServicio <= 0) {
    return {
      kmRodados: 0,
      kmRestantes: intervaloKm,
      porcentajeRestante: 100,
      esVencido: false,
      esInvalido: true,
      mensajeError: "Ingresa un kilometraje válido.",
    };
  }

  if (odometroServicio > odometroActualBus) {
    return {
      kmRodados: 0,
      kmRestantes: intervaloKm,
      porcentajeRestante: 100,
      esVencido: false,
      esInvalido: true,
      mensajeError: `El kilometraje del cambio (${odometroServicio.toLocaleString()} km) no puede ser mayor al odómetro actual del autobús (${odometroActualBus.toLocaleString()} km).`,
    };
  }

  const kmRodados = Math.max(0, odometroActualBus - odometroServicio);
  const kmRestantes = Math.max(0, intervaloKm - kmRodados);
  const porcentajeRestante = Math.max(0, Math.min(100, Math.round((kmRestantes / intervaloKm) * 100)));
  const esVencido = kmRodados >= intervaloKm;

  let advertencia: string | undefined;
  if (esVencido) {
    advertencia = `⚠️ Con este kilometraje el componente ya rodó ${kmRodados.toLocaleString()} km y figurará como VENCIDO para cambio inmediato.`;
  } else if (kmRestantes < 1000) {
    advertencia = `⚠️ Atención: restan solo ${kmRestantes.toLocaleString()} km de vida útil (${porcentajeRestante}% restante).`;
  }

  return {
    kmRodados,
    kmRestantes,
    porcentajeRestante,
    esVencido,
    esInvalido: false,
    advertencia,
  };
}

/**
 * Guarda o actualiza un registro de pago de parada técnica.
 * Aplica la regla de blindaje contable: si el servicio es en fecha pasada y pagó el Ayudante,
 * se marca descontadoEnVT = true para que NUNCA descuente en el arqueo del día activo del ayudante.
 */
export function saveParadaPago(registro: ParadaPagoRegistro): void {
  if (typeof window === 'undefined') return;
  try {
    const today = new Date().toISOString().split('T')[0];

    // 1. Armonizar odómetro de servicio y odómetro de registro
    if (typeof registro.odometroServicio === 'number' && registro.odometroServicio > 0) {
      registro.odometroKm = registro.odometroServicio;
    } else if (typeof registro.odometroKm === 'number' && registro.odometroKm > 0) {
      registro.odometroServicio = registro.odometroKm;
    }

    // 2. Cálculo de desgaste y detección de regularización retroactiva
    if (typeof registro.odometroActualBus === 'number' && typeof registro.odometroServicio === 'number') {
      registro.kmRodadosDesdeServicio = Math.max(0, registro.odometroActualBus - registro.odometroServicio);
      if (registro.odometroServicio < registro.odometroActualBus || registro.fecha < today) {
        registro.esRetroactivo = true;
      }
    } else if (registro.fecha < today) {
      registro.esRetroactivo = true;
    }

    // 3. Blindaje Inmutable del Arqueo de Ruta:
    // Si el servicio ocurrió en fecha pasada (fecha < today) y el pagador fue el Ayudante,
    // la caja de ese día ya fue liquidada en el pasado. Se marca descontadoEnVT = true para
    // que la caja y arqueo del ayudante de HOY permanezcan 100% blindados e intactos.
    if (registro.pagador === 'AYUDANTE' && registro.fecha < today) {
      registro.descontadoEnVT = true;
    }

    // 4. Cálculo Automático de Durabilidad y Alerta de Garantía (v3.61.79)
    if (
      registro.duracionKmAnterior === undefined &&
      registro.odometroServicio &&
      registro.odometroServicio > 0 &&
      (registro.detalleTrabajo || registro.estacionNombre || (registro.piezasRepuesto && registro.piezasRepuesto.length > 0))
    ) {
      const componenteTexto =
        registro.piezasRepuesto && registro.piezasRepuesto.length > 0
          ? registro.piezasRepuesto.map((p) => p.descripcion).join(' ') + ' ' + (registro.detalleTrabajo || '')
          : registro.detalleTrabajo || registro.estacionNombre || '';

      const dur = calcularDurabilidadRepuesto(
        registro.busId,
        componenteTexto,
        registro.odometroServicio,
        registro.fecha || today
      );
      if (dur.duracionKm !== undefined) {
        registro.duracionKmAnterior = dur.duracionKm;
        registro.diasDesdeAnterior = dur.dias;
        if (dur.alertaGarantia) {
          registro.alertaGarantia = true;
        }
      }
    }

    const raw = localStorage.getItem(STORAGE_PARADAS_KEY);
    const list: ParadaPagoRegistro[] = raw ? JSON.parse(raw) : [];
    const idx = list.findIndex(p => p.id === registro.id);
    if (idx >= 0) {
      list[idx] = registro;
    } else {
      list.unshift(registro);
    }
    localStorage.setItem(STORAGE_PARADAS_KEY, JSON.stringify(list));
    window.dispatchEvent(new CustomEvent('rg_paradas_pago_updated', { detail: { busId: registro.busId, paradaId: registro.id } }));
  } catch (err) {
    console.error('Error guardando pago de parada:', err);
  }
}

/**
 * Obtiene todas las paradas de una unidad asegurando compatibilidad retroactiva
 */
export function getParadasPagoByBus(busId: string, includeAnulados = false): ParadaPagoRegistro[] {
  if (typeof window === 'undefined') return [];
  try {
    // Sincronizar de forma segura gastos previos que no tengan parada técnica aún
    syncRetroactiveParadasFromExpenses(busId);

    const raw = localStorage.getItem(STORAGE_PARADAS_KEY);
    if (!raw) return [];
    const list: ParadaPagoRegistro[] = JSON.parse(raw);
    const busDisco = busId.replace(/^BUS-/i, '');
    return list
      .filter(p => {
        const matchesBus = p.busId === busId || p.disco === busDisco || p.disco === busId;
        if (!matchesBus) return false;
        if (!includeAnulados && p.estado === 'ANULADO') return false;
        return true;
      })
      .map(p => ({
        ...p,
        costoTotal: Number(p.costoTotal) || 0,
        odometroKm: Number(p.odometroKm) || 0,
        odometroServicio: p.odometroServicio ? Number(p.odometroServicio) : (Number(p.odometroKm) || 0),
        montoCubiertoAyudante: Number(p.montoCubiertoAyudante) || 0,
        socioMontoTransferido: p.socioMontoTransferido !== undefined ? (Number(p.socioMontoTransferido) || 0) : undefined,
        socioSaldoPendiente: p.socioSaldoPendiente !== undefined ? (Number(p.socioSaldoPendiente) || 0) : undefined,
      }))
      .sort((a, b) => {
        // 1. Criterio Maestro: Fecha descendente (más reciente arriba)
        const dateA = a.fecha || '';
        const dateB = b.fecha || '';
        if (dateA !== dateB) {
          return dateB.localeCompare(dateA);
        }
        // 2. Si la fecha es idéntica: Odómetro de servicio descendente (mayor km arriba)
        const kmA = (a.odometroServicio && a.odometroServicio > 0) ? a.odometroServicio : (a.odometroKm || 0);
        const kmB = (b.odometroServicio && b.odometroServicio > 0) ? b.odometroServicio : (b.odometroKm || 0);
        if (kmA !== kmB) {
          return kmB - kmA;
        }
        // 3. Fallback: Creación cronológica en base de datos descendente
        const timeA = a.createdAt || a.id || '';
        const timeB = b.createdAt || b.id || '';
        return timeB.localeCompare(timeA);
      });
  } catch {
    return [];
  }
}

/**
 * Motor de búsqueda y filtrado multi-criterio 100% offline para el historial de paradas
 * Cero llamadas a red, búsqueda predictiva instantánea (< 2ms)
 */
export function filtrarParadasPagoOffline(
  paradas: ParadaPagoRegistro[],
  criterioTexto: string = '',
  filtroEstacion: string = 'TODAS'
): ParadaPagoRegistro[] {
  if (!Array.isArray(paradas) || paradas.length === 0) return [];

  const queryNorm = criterioTexto.trim().toLowerCase();

  return paradas.filter(p => {
    // 1. Filtro por tipo o estación si no es 'TODAS'
    if (filtroEstacion !== 'TODAS') {
      const estId = (p.estacionId || '').toUpperCase();
      const estNom = (p.estacionNombre || '').toUpperCase();
      const desc = `${estNom} ${p.notas || ''} ${p.codigosMantenimiento?.join(' ') || ''}`.toUpperCase();

      if (filtroEstacion === 'LUBRICADORA' && !estId.includes('LUBRICADORA') && !desc.includes('ACEITE') && !desc.includes('FILTRO')) {
        return false;
      }
      if (filtroEstacion === 'FRENOS' && !estId.includes('FRENO') && !desc.includes('ZAPATA') && !desc.includes('RACHE') && !desc.includes('BOCINA')) {
        return false;
      }
      if (filtroEstacion === 'AIRE' && !estId.includes('AIRE') && !desc.includes('ADMISION') && !desc.includes('TOBERA') && !desc.includes('COMPRESOR')) {
        return false;
      }
      if (filtroEstacion === 'LLANTAS' && !estId.includes('LLANTA') && !desc.includes('ALINEAC') && !desc.includes('ROTAC')) {
        return false;
      }
      if (filtroEstacion === 'MAYOR' && !estId.includes('MAYOR') && !desc.includes('CAJA') && !desc.includes('CORONA') && !desc.includes('EMBRAGUE')) {
        return false;
      }
      if (filtroEstacion === 'ARREGLOS' && !estId.includes('ARREGLO') && !desc.includes('ARREGLO') && !desc.includes('NOVEDAD') && !desc.includes('EXTRAORDINARIO')) {
        return false;
      }
    }

    // 2. Filtro predictivo de texto libre (busca en nombre, taller, notas, factura, codigos, pagador)
    if (!queryNorm) return true;

    const textoCompleto = [
      p.estacionNombre || '',
      p.taller || '',
      p.detalleTrabajo || '',
      p.factura || '',
      p.pagador || '',
      Array.isArray(p.itemsRealizados) ? p.itemsRealizados.join(' ') : '',
      Array.isArray(p.codigosMantenimiento) ? p.codigosMantenimiento.join(' ') : '',
      p.odometroServicio ? `${p.odometroServicio} km` : '',
      p.odometroKm ? `${p.odometroKm} km` : '',
      p.costoTotal ? `$${p.costoTotal}` : '',
      p.fecha || '',
    ].join(' ').toLowerCase();

    return textoCompleto.includes(queryNorm);
  });
}

/**
 * Obtiene paradas que pagó el ayudante pendientes de descontar en el arqueo de la fecha indicada
 */
export function getParadasAyudantePendientesArqueo(busId: string, fecha: string): ParadaPagoRegistro[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_PARADAS_KEY);
    if (!raw) return [];
    const list: ParadaPagoRegistro[] = JSON.parse(raw);
    return list.filter(
      p => p.busId === busId && p.fecha === fecha && p.pagador === 'AYUDANTE' && !p.descontadoEnVT
    );
  } catch {
    return [];
  }
}

/**
 * Marca una o varias paradas como formalmente descontadas en el Arqueo General de la VT
 */
export function markParadasComoDescontadas(paradaIds: string[]): void {
  if (typeof window === 'undefined' || paradaIds.length === 0) return;
  try {
    const raw = localStorage.getItem(STORAGE_PARADAS_KEY);
    if (!raw) return;
    const list: ParadaPagoRegistro[] = JSON.parse(raw);
    const setIds = new Set(paradaIds);
    let modificado = false;
    const updated = list.map(p => {
      if (setIds.has(p.id)) {
        modificado = true;
        return { ...p, descontadoEnVT: true };
      }
      return p;
    });
    if (modificado) {
      localStorage.setItem(STORAGE_PARADAS_KEY, JSON.stringify(updated));
    }
  } catch (err) {
    console.error('Error marcando paradas descontadas:', err);
  }
}

/**
 * Obtiene el déficit operativo arrastrado de una unidad.
 * A partir de v3.61.22 (Opción 2 - Independencia Contable Diaria):
 * Cada arqueo diario cierra en su propio día sin arrastrar saldos al siguiente turno
 * para evitar doble descuento en la contabilidad mensual del socio.
 * Limpia automáticamente cualquier residuo previo en dispositivos de suscriptores actuales.
 */
export function getDeficitArrastradoVT(busId: string): DeficitArrastradoVT | null {
  if (typeof window === 'undefined') return null;
  try {
    localStorage.removeItem(`${STORAGE_DEFICIT_PREFIX}${busId}`);
  } catch {
    // ignore
  }
  return null;
}

/**
 * Mantenida por compatibilidad de firma: limpia cualquier saldo previo sin arrastrar deuda al siguiente VT.
 */
export function saveDeficitArrastradoVT(
  busId: string,
  _amount?: number,
  _fechaOrigen?: string,
  _descripcion?: string,
  _tallerOrigen?: string
): void {
  clearDeficitArrastradoVT(busId);
}

/**
 * Elimina o extingue el déficit arrastrado cuando ha sido completamente cubierto
 */
export function clearDeficitArrastradoVT(busId: string): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(`${STORAGE_DEFICIT_PREFIX}${busId}`);
  } catch {
    // ignore
  }
}

/**
 * Obtiene un registro de parada técnica asociado a un ID de gasto contable
 */
export function getParadaPagoByExpenseId(expenseId: string): ParadaPagoRegistro | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const raw = localStorage.getItem(STORAGE_PARADAS_KEY);
    if (!raw) return undefined;
    const list: ParadaPagoRegistro[] = JSON.parse(raw);
    return list.find(p => p.ownerExpenseId === expenseId);
  } catch {
    return undefined;
  }
}

/**
 * Actualiza el saldo pendiente y transferido de una parada técnica cuando el socio realiza un abono
 */
export function updateParadaPagoAbono(expenseId: string, montoAbono: number): void {
  if (typeof window === 'undefined' || montoAbono <= 0) return;
  try {
    const raw = localStorage.getItem(STORAGE_PARADAS_KEY);
    if (!raw) return;
    const list: ParadaPagoRegistro[] = JSON.parse(raw);
    let modificado = false;
    const updated = list.map(p => {
      if (p.ownerExpenseId === expenseId) {
        modificado = true;
        const prevTransferido = p.socioMontoTransferido || 0;
        const nuevoTransferido = Math.min(p.costoTotal, prevTransferido + montoAbono);
        const nuevoSaldo = Math.max(0, p.costoTotal - nuevoTransferido);
        return {
          ...p,
          socioMontoTransferido: nuevoTransferido,
          socioSaldoPendiente: nuevoSaldo,
          socioModalidad: (nuevoSaldo <= 0 ? 'TRANSFERENCIA_TOTAL' : 'TRANSFERENCIA_PARCIAL') as SocioModalidadPago,
        };
      }
      return p;
    });
    if (modificado) {
      localStorage.setItem(STORAGE_PARADAS_KEY, JSON.stringify(updated));
      window.dispatchEvent(new CustomEvent('rg_paradas_pago_updated', { detail: { expenseId } }));
    }
  } catch (err) {
    console.error('Error actualizando abono en parada técnica:', err);
  }
}


/**
 * Actualiza detalles técnicos de una parada en almacenamiento local (para "Aclarar detalle")
 * sin modificar los montos contables ni saldos pendientes.
 */
export function updateParadaDetalleLocal(
  paradaId: string,
  updates: Partial<
    Pick<
      ParadaPagoRegistro,
      | 'detalleTrabajo'
      | 'codigosMantenimiento'
      | 'itemsRealizados'
      | 'piezasRepuesto'
      | 'impresionesGenerales'
      | 'odometroKm'
      | 'odometroServicio'
      | 'taller'
      | 'factura'
      | 'notas'
    >
  >
): ParadaPagoRegistro | null {
  if (typeof window === 'undefined' || !paradaId) return null;
  try {
    const raw = localStorage.getItem(STORAGE_PARADAS_KEY);
    if (!raw) return null;
    const list: ParadaPagoRegistro[] = JSON.parse(raw);
    const idx = list.findIndex((p) => p.id === paradaId);
    if (idx === -1) return null;
    const prev = list[idx];
    const nextOdo =
      typeof updates.odometroServicio === 'number' && updates.odometroServicio > 0
        ? Math.round(updates.odometroServicio)
        : typeof updates.odometroKm === 'number' && updates.odometroKm > 0
        ? Math.round(updates.odometroKm)
        : prev.odometroServicio || prev.odometroKm;

    const updatedItem: ParadaPagoRegistro = {
      ...prev,
      ...updates,
      odometroKm: nextOdo,
      odometroServicio: nextOdo > 0 ? nextOdo : prev.odometroServicio,
    };
    list[idx] = updatedItem;
    localStorage.setItem(STORAGE_PARADAS_KEY, JSON.stringify(list));
    window.dispatchEvent(
      new CustomEvent('rg_paradas_pago_updated', {
        detail: { busId: updatedItem.busId, paradaId, updatedDetalle: true },
      })
    );
    return updatedItem;
  } catch (err) {
    console.error('Error actualizando detalle técnico de parada:', err);
    return null;
  }
}

/**
 * FASE B: Anula y elimina un registro de parada técnica en CASCADA LIMPIA:
 * 1. Lo retira del historial de paradas de la unidad.
 * 2. Si generó un gasto contable al Socio (ownerExpenseId), lo elimina de OwnerExpense y deudas.
 * 3. Si afectó el arqueo pendiente del ayudante, lo cancela para que no descuente en VT.
 * 4. Emite eventos reactivos globales para actualizar la UI en vivo.
 */
export async function deleteParadaPagoCascada(paradaId: string): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  try {
    recordDeletedParadaId(paradaId);
    if (paradaId.startsWith('PARADA-RETRO-')) {
      const origExpenseId = paradaId.replace('PARADA-RETRO-', '');
      recordDeletedExpenseId(origExpenseId);
      recordDeletedParadaId(origExpenseId);
    }
    const raw = localStorage.getItem(STORAGE_PARADAS_KEY);
    if (!raw) return false;
    const list: ParadaPagoRegistro[] = JSON.parse(raw);
    const target = list.find(p => p.id === paradaId);
    if (!target) return false;

    // 1. Eliminar de la lista de paradas
    const updatedList = list.filter(p => p.id !== paradaId);
    localStorage.setItem(STORAGE_PARADAS_KEY, JSON.stringify(updatedList));

    // 2. Si tenía gasto de socio vinculado o derivado, eliminarlo en cascada tanto en local como en la nube (Fase A)
    const relatedExpenseId = target.ownerExpenseId || (paradaId.startsWith('PARADA-RETRO-') ? paradaId.replace('PARADA-RETRO-', '') : null);
    if (relatedExpenseId) {
      recordDeletedExpenseId(relatedExpenseId);
      recordDeletedParadaId(relatedExpenseId);
      recordDeletedParadaId(`PARADA-RETRO-${relatedExpenseId}`);
      deleteOwnerExpense(relatedExpenseId);
      deleteOwnerExpenseFromApi(relatedExpenseId).catch(err => console.warn('Aviso eliminación en nube:', err));
      window.dispatchEvent(new CustomEvent('rg_owner_expenses_sync', { detail: { expenseId: relatedExpenseId, deleted: true } }));
    }

    // 3. Notificar actualización reactiva a todos los componentes
    window.dispatchEvent(new CustomEvent('rg_paradas_pago_updated', { detail: { busId: target.busId, paradaId, deleted: true } }));
    return true;
  } catch (err) {
    console.error('Error al eliminar parada técnica en cascada:', err);
    return false;
  }
}

/**
 * FASE B (v3.60.28): Anulación Segura (Soft Delete) de parada técnica en CASCADA AUDITADA:
 * 1. Marca la parada como estado = 'ANULADO', con timestamp, usuario y motivo.
 * 2. Si tenía gasto vinculado, ejecuta Soft Delete en OwnerExpense en local y nube.
 * 3. Cancela saldos pendientes con taller para no distorsionar deudas.
 * 4. Emite eventos reactivos globales preservando la inmutabilidad del tacómetro.
 */
export async function anularParadaPagoCascada(
  paradaId: string,
  motivo = 'Anulado por usuario',
  usuario = 'Socio Propietario',
  hardDelete = false
): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  try {
    if (hardDelete) {
      return deleteParadaPagoCascada(paradaId);
    }

    const raw = localStorage.getItem(STORAGE_PARADAS_KEY);
    if (!raw) return false;
    const list: ParadaPagoRegistro[] = JSON.parse(raw);
    const targetIndex = list.findIndex(p => p.id === paradaId);
    if (targetIndex === -1) return false;
    const target = list[targetIndex];

    // Marcar como ANULADO
    list[targetIndex] = {
      ...target,
      estado: 'ANULADO',
      anuladoAt: new Date().toISOString(),
      anuladoPor: usuario,
      motivoAnulacion: motivo,
      socioSaldoPendiente: 0,
    };
    localStorage.setItem(STORAGE_PARADAS_KEY, JSON.stringify(list));

    // Si tenía gasto contable vinculado, anularlo en cascada con soft delete
    const relatedExpenseId = target.ownerExpenseId || (paradaId.startsWith('PARADA-RETRO-') ? paradaId.replace('PARADA-RETRO-', '') : null);
    if (relatedExpenseId) {
      deleteOwnerExpense(relatedExpenseId, motivo, usuario, false);
      deleteOwnerExpenseFromApi(relatedExpenseId, motivo, usuario, false).catch(err => console.warn('Aviso anulación en nube:', err));
      window.dispatchEvent(new CustomEvent('rg_owner_expenses_sync', { detail: { expenseId: relatedExpenseId, status: 'ANULADO' } }));
    }

    // Notificar actualización reactiva
    window.dispatchEvent(new CustomEvent('rg_paradas_pago_updated', { detail: { busId: target.busId, paradaId, status: 'ANULADO' } }));
    return true;
  } catch (err) {
    console.error('Error al anular parada técnica en cascada:', err);
    return false;
  }
}

/**
 * FASE A: Limpieza total de registros de paradas de prueba para una unidad específica (Local + Nube)
 */
export async function clearAllParadasByBus(busId: string): Promise<number> {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = localStorage.getItem(STORAGE_PARADAS_KEY);
    if (!raw) return 0;
    const list: ParadaPagoRegistro[] = JSON.parse(raw);
    const paradasDeBus = list.filter(p => p.busId === busId);

    // Eliminar gastos asociados y registrar tombstones tanto local como en nube (Fase A)
    paradasDeBus.forEach(p => {
      recordDeletedParadaId(p.id);
      const relatedExpId = p.ownerExpenseId || (p.id.startsWith('PARADA-RETRO-') ? p.id.replace('PARADA-RETRO-', '') : null);
      if (relatedExpId) {
        recordDeletedExpenseId(relatedExpId);
        recordDeletedParadaId(relatedExpId);
        recordDeletedParadaId(`PARADA-RETRO-${relatedExpId}`);
        deleteOwnerExpense(relatedExpId);
        deleteOwnerExpenseFromApi(relatedExpId).catch(() => {});
      }
    });

    // Purgar también en la base de datos central en la nube
    clearAllParadaExpensesFromApi(busId).catch(() => {});

    const restantes = list.filter(p => p.busId !== busId);
    localStorage.setItem(STORAGE_PARADAS_KEY, JSON.stringify(restantes));

    window.dispatchEvent(new CustomEvent('rg_owner_expenses_sync', { detail: { busId, cleared: true } }));
    window.dispatchEvent(new CustomEvent('rg_paradas_pago_updated', { detail: { busId, cleared: true } }));
    return paradasDeBus.length;
  } catch (err) {
    console.error('Error al limpiar paradas de prueba del bus:', err);
    return 0;
  }
}
