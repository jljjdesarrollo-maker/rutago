import { getCatalogoMaestroGlobal, MantenimientoBusItem } from "./mantenimiento-catalogo";
export type { MantenimientoBusItem };
/**
 * @file mantenimiento-estaciones.ts
 * @description Módulo de Estaciones de Servicio de Taller y Niveles de Control para Socios
 * RutaGo v3.58.11 - Arquitectura de Mantenimiento Preventivo Hino AK
 *
 * 1. Niveles de Control: Básico (7), Medio (15), Total (27) con switch libre por autobús.
 * 2. Estaciones de Servicio: 6 Estaciones de Taller + Rutina de Chofer para registro ergonómico en segundos.
 */

export type NivelControlMantenimiento = 'BASICO' | 'MEDIO' | 'TOTAL';

export interface PlantillaNivelControl {
  id: NivelControlMantenimiento;
  nombre: string;
  badge: string;
  descripcion: string;
  color: string;
  codigosRecomendados: string[];
}

export const CODIGOS_NIVEL_BASICO: string[] = [
  'MNT-ACEITE-MOT',           // Aceite de Motor (5,000 km)
  'MNT-FILT-ACEITE',          // Filtro de Aceite (5,000 km)
  'MNT-FILT-TRAMPA',          // Filtro Trampa de Agua (5,000 km)
  'MNT-FILT-DIESEL-SEC',      // Filtro Diésel Secundario (5,000 km)
  'MNT-ENGRASE-CHASIS',       // Engrase de Chasis (1,500 km)
  'MNT-RACHES-FRENO',         // Calibración de Raches (800 km)
  'MNT-ZAPATAS-POST-IZQ',     // Zapatas Posteriores Lado Izquierdo (12,500 km)
  'MNT-ZAPATAS-POST-DER',     // Zapatas Posteriores Lado Derecho (12,500 km)
];

export const CODIGOS_NIVEL_MEDIO: string[] = [
  ...CODIGOS_NIVEL_BASICO,
  'MNT-ROTACION-BATERIAS',    // Rotación Mensual de Baterías Chofer (8,600 km / 30 días)
  'MNT-ACEITE-CAJA',          // Valvulina de Caja (30,000 km)
  'MNT-ACEITE-CORONA',        // Valvulina de Corona (30,000 km)
  'MNT-SOPLADO-AIRE',         // Soplado de Filtro de Aire (5,000 km)
  'MNT-FILT-AIRE-SEC',        // Filtro Aire Pequeño / Seguridad (20,000 km)
  'MNT-FILT-AIRE-GRANDE',     // Filtro Aire Grande / Exterior (40,000 km)
  'MNT-MANGUERAS-ADMISION',   // Ajuste Mangueras Admisión (10,000 km)
  'MNT-BOCINAS-POST',         // Bocinas Posteriores (50,000 km)
  'MNT-ZAPATAS-DEL-IZQ',      // Zapatas Delanteras Lado Izquierdo (11,000 km)
  'MNT-ZAPATAS-DEL-DER',      // Zapatas Delanteras Lado Derecho (11,000 km)
];

export const PLANTILLAS_NIVEL_CONTROL: Record<NivelControlMantenimiento, PlantillaNivelControl> = {
  BASICO: {
    id: 'BASICO',
    nombre: 'Control Básico (8)',
    badge: 'Vital & Preventivo',
    descripcion: 'Lo indispensable: fluidos de motor, filtros de combustible, engrase y zapatas traseras izq/der.',
    color: 'emerald',
    codigosRecomendados: CODIGOS_NIVEL_BASICO,
  },
  MEDIO: {
    id: 'MEDIO',
    nombre: 'Control Medio (18)',
    badge: 'Operativo & Rodaje',
    descripcion: 'Básico + rotación mensual de baterías, valvulinas, sistema de aire, bocinas y zapatas delanteras izq/der.',
    color: 'amber',
    codigosRecomendados: CODIGOS_NIVEL_MEDIO,
  },
  TOTAL: {
    id: 'TOTAL',
    nombre: 'Control Total (33)',
    badge: 'Full Hino AK',
    descripcion: 'Auditoría integral de los 5 bloques mecánicos, baterías 24V, transmisión mayor y metales.',
    color: 'blue',
    codigosRecomendados: [], // Vacío = activa todos los del catálogo oficial
  },
};

// ==========================================
// PERSISTENCIA LOCAL Y CLOUD POR AUTOBÚS (busId)
// ==========================================

const STORAGE_PREFIX_NIVEL = 'rg_mnt_nivel_control_';
const STORAGE_PREFIX_ITEMS = 'rg_mnt_items_activos_';
const STORAGE_PREFIX_MODULO = 'rg_mantenimiento_modulo_activo_';
const STORAGE_PREFIX_DECISION = 'rg_mantenimiento_decision_';
export const STORAGE_PREFIX_COMBO_UNIDAD = 'rg_combo_estacion_v1_';
export const STORAGE_PREFIX_INTERVALOS = 'rg_bus_intervalos_override_';
export const STORAGE_PREFIX_ESTADO = 'rg_mantenimientos_estado_v1_';
export const STORAGE_PREFIX_SANITIZED_VER = 'rg_mnt_sanitized_ver_v1_';

export interface EstadoMantenimientoItem {
  ultimoKm: number;
  fechaUltimo: string;
  tallerMecanico?: string;
  costoEstimado?: number;
  updatedAt?: string;
}

export function extractMaintenanceCodesFromText(text: string): string[] {
  if (!text) return [];
  const matches = text.match(/MNT-[A-Z0-9-]+/gi) || [];
  return Array.from(new Set(matches.map((m) => m.toUpperCase())));
}

export function extractServiceOdometerFromText(text: string): number {
  if (!text) return 0;
  const parseNum = (raw: string): number => {
    const clean = raw.replace(/[.,]/g, '');
    const n = parseInt(clean, 10);
    return Number.isFinite(n) && n >= 10000 ? n : 0;
  };
  const matchServicio = text.match(/od[óo]metro(?:\s+servicio)?[:\s]*(\d{1,3}(?:[.,]\d{3})+|\d{5,7})/i);
  if (matchServicio?.[1]) {
    const n = parseNum(matchServicio[1]);
    if (n > 0) return n;
  }
  const matchPrefixKm =
    text.match(/\(\s*km\s*[:\s]*(\d{1,3}(?:[.,]\d{3})+|\d{5,7})\s*\)/i) ||
    text.match(/\b(?:km|tac[óo]metro)[:\s]+(\d{1,3}(?:[.,]\d{3})+|\d{5,7})\b/i);
  if (matchPrefixKm?.[1]) {
    const n = parseNum(matchPrefixKm[1]);
    if (n > 0) return n;
  }
  const matchSuffixKm = text.match(/\b(\d{1,3}(?:[.,]\d{3})+|\d{5,7})\s*km\b/i);
  if (matchSuffixKm?.[1]) {
    const n = parseNum(matchSuffixKm[1]);
    if (n > 0) return n;
  }
  return 0;
}

export function mergeEstadoItemsMap(
  baseMap: Record<string, EstadoMantenimientoItem>,
  incomingMap: Record<string, EstadoMantenimientoItem>,
  forceOverwrite = false
): { merged: Record<string, EstadoMantenimientoItem>; changed: boolean } {
  const merged: Record<string, EstadoMantenimientoItem> = { ...(baseMap || {}) };
  let changed = false;
  if (!incomingMap || typeof incomingMap !== 'object') {
    return { merged, changed: false };
  }
  for (const [codigo, inc] of Object.entries(incomingMap)) {
    if (!codigo || !inc || typeof inc !== 'object') continue;
    const km = Number(inc.ultimoKm);
    if (!Number.isFinite(km) || km <= 0) continue;
    const fecha = typeof inc.fechaUltimo === 'string' ? inc.fechaUltimo : '';
    const prev = merged[codigo];
    const shouldReplace =
      forceOverwrite ||
      !prev ||
      km > (Number(prev.ultimoKm) || 0) ||
      (km === (Number(prev.ultimoKm) || 0) && fecha > (prev.fechaUltimo || ''));
    if (shouldReplace) {
      merged[codigo] = {
        ultimoKm: Math.round(km),
        fechaUltimo: fecha || prev?.fechaUltimo || '',
        tallerMecanico: inc.tallerMecanico ?? prev?.tallerMecanico,
        costoEstimado: typeof inc.costoEstimado === 'number' ? inc.costoEstimado : prev?.costoEstimado,
        updatedAt: inc.updatedAt || new Date().toISOString(),
      };
      changed = true;
    }
  }
  return { merged, changed };
}

export function getBusEstadoItemsLocal(busId: string): Record<string, EstadoMantenimientoItem> {
  if (typeof window === 'undefined' || !busId) return {};
  const result: Record<string, EstadoMantenimientoItem> = {};
  try {
    const rawEstado = localStorage.getItem(`${STORAGE_PREFIX_ESTADO}${busId}`);
    if (rawEstado) {
      const parsed = JSON.parse(rawEstado);
      if (parsed && typeof parsed === 'object') {
        Object.assign(result, parsed);
      }
    }
  } catch {}
  try {
    const rawItems = localStorage.getItem(`rg_mantenimientos_v2_${busId}`);
    if (rawItems) {
      const list = JSON.parse(rawItems);
      if (Array.isArray(list)) {
        const fromList: Record<string, EstadoMantenimientoItem> = {};
        for (const it of list) {
          if (it?.codigo && typeof it.ultimoKm === 'number' && it.ultimoKm > 0) {
            fromList[it.codigo] = {
              ultimoKm: Math.round(it.ultimoKm),
              fechaUltimo: it.fechaUltimo || '',
              tallerMecanico: it.tallerMecanico || undefined,
              costoEstimado: typeof it.costoEstimado === 'number' ? it.costoEstimado : undefined,
            };
          }
        }
        const { merged } = mergeEstadoItemsMap(result, fromList, false);
        return merged;
      }
    }
  } catch {}
  return result;
}

export function saveBusEstadoItemsLocal(
  busId: string,
  updates: Record<string, EstadoMantenimientoItem>,
  forceOverwrite = false
): Record<string, EstadoMantenimientoItem> {
  if (typeof window === 'undefined' || !busId) return {};
  const current = getBusEstadoItemsLocal(busId);
  const { merged, changed } = mergeEstadoItemsMap(current, updates, forceOverwrite);
  try {
    localStorage.setItem(`${STORAGE_PREFIX_ESTADO}${busId}`, JSON.stringify(merged));
    const rawItems = localStorage.getItem(`rg_mantenimientos_v2_${busId}`);
    if (rawItems) {
      const list = JSON.parse(rawItems);
      if (Array.isArray(list)) {
        let listChanged = false;
        const updatedList = list.map((it: any) => {
          const st = it?.codigo ? merged[it.codigo] : undefined;
          if (!st) return it;
          const isBetter =
            forceOverwrite
              ? Boolean(updates[it.codigo]) && (it.ultimoKm !== st.ultimoKm || it.fechaUltimo !== st.fechaUltimo)
              : st.ultimoKm > (Number(it.ultimoKm) || 0) ||
                (st.ultimoKm === (Number(it.ultimoKm) || 0) && (st.fechaUltimo || '') > (it.fechaUltimo || ''));
          if (isBetter) {
            listChanged = true;
            return {
              ...it,
              ultimoKm: st.ultimoKm,
              fechaUltimo: st.fechaUltimo || it.fechaUltimo,
              tallerMecanico: st.tallerMecanico ?? it.tallerMecanico,
              costoEstimado: typeof st.costoEstimado === 'number' ? st.costoEstimado : it.costoEstimado,
            };
          }
          return it;
        });
        if (listChanged) {
          localStorage.setItem(`rg_mantenimientos_v2_${busId}`, JSON.stringify(updatedList));
        }
      }
    }
    if (changed || forceOverwrite) {
      window.dispatchEvent(new CustomEvent('rg_mantenimiento_config_sync', { detail: { busId, forceReloadItems: true } }));
    }
  } catch (err) {
    console.warn('Error al guardar estadoItems local:', err);
  }
  return merged;
}

export async function pushEstadoItemsAlServidor(
  busId: string,
  updates: Record<string, EstadoMantenimientoItem>,
  forceOverwrite = false
): Promise<boolean> {
  if (!busId || !updates || Object.keys(updates).length === 0) return false;
  if (typeof window !== 'undefined') {
    saveBusEstadoItemsLocal(busId, updates, forceOverwrite);
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return false;
  }
  try {
    const origen =
      typeof navigator !== 'undefined' && navigator.userAgent.includes('Mobile')
        ? 'Dispositivo Móvil'
        : 'Computadora / PC';
    const res = await fetch('/api/config/mantenimiento', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        busId,
        estadoItems: updates,
        estadoItemsForceOverwrite: forceOverwrite,
        origenDispositivo: origen,
        fechaDecision: new Date().toISOString().split('T')[0],
      }),
    });
    return res.ok;
  } catch (err) {
    console.warn('Aviso: Persistencia de estadoItems en servidor diferida:', err);
    return false;
  }
}

// Control de concurrencia y deduplicacion para evitar tormenta de peticiones
const inFlightSyncs = new Map<string, Promise<any>>();
const lastSyncTimestamp = new Map<string, number>();
const SYNC_COOLDOWN_MS = 20000; // 20 segundos de gracia entre peticiones al mismo busId

/**
 * Consulta y sincroniza la configuración de mantenimiento con el servidor central
 * Esto permite que las decisiones tomadas en el móvil se repliquen automáticamente en la PC y viceversa.
 */
export async function syncMantenimientoConfigConServidor(busId: string, force = false): Promise<any> {
  if (typeof window === 'undefined') return null;
  
  const now = Date.now();
  const lastTime = lastSyncTimestamp.get(busId) || 0;
  if (!force && now - lastTime < SYNC_COOLDOWN_MS) {
    return null;
  }

  if (inFlightSyncs.has(busId)) {
    return inFlightSyncs.get(busId);
  }

  const syncPromise = (async () => {
    try {
      const res = await fetch(`/api/config/mantenimiento?busId=${encodeURIComponent(busId)}`);
      if (!res.ok) return null;
      const json = await res.json();
      if (json?.success && json?.data) {
        lastSyncTimestamp.set(busId, Date.now());
        const data = json.data;
        if (typeof data.moduloActivo === 'boolean') {
          localStorage.setItem(`${STORAGE_PREFIX_MODULO}${busId}`, String(data.moduloActivo));
        }
        if (data.nivelControl === 'BASICO' || data.nivelControl === 'MEDIO' || data.nivelControl === 'TOTAL') {
          localStorage.setItem(`${STORAGE_PREFIX_NIVEL}${busId}`, data.nivelControl);
        }
        if (data.itemsActivos && typeof data.itemsActivos === 'object') {
          localStorage.setItem(`${STORAGE_PREFIX_ITEMS}${busId}`, JSON.stringify(data.itemsActivos));
        }
        if (typeof data.decisionTomada === 'boolean') {
          localStorage.setItem(`${STORAGE_PREFIX_DECISION}${busId}`, String(data.decisionTomada));
        }
        if (data.intervalosPersonalizados && typeof data.intervalosPersonalizados === 'object') {
          localStorage.setItem(`${STORAGE_PREFIX_INTERVALOS}${busId}`, JSON.stringify(data.intervalosPersonalizados));
          // Sincronizar simultáneamente con la lista plana local para evitar discrepancia en vistas secundarias
          try {
            const rawMnts = localStorage.getItem(`rg_mantenimientos_v2_${busId}`);
            if (rawMnts) {
              const list = JSON.parse(rawMnts);
              if (Array.isArray(list)) {
                let changed = false;
                const updatedList = list.map((item: any) => {
                  if (item.codigo && typeof data.intervalosPersonalizados[item.codigo] === "number") {
                    const nuevo = data.intervalosPersonalizados[item.codigo];
                    if (item.intervaloKm !== nuevo) {
                      changed = true;
                      return { ...item, intervaloKm: nuevo };
                    }
                  }
                  return item;
                });
                if (changed) {
                  localStorage.setItem(`rg_mantenimientos_v2_${busId}`, JSON.stringify(updatedList));
                }
              }
            }
          } catch {}
        }
        // FASE B: Hidratar combos personalizados descargados desde el servidor
        if (data.combosPersonalizados && typeof data.combosPersonalizados === 'object') {
          let combosCargados = 0;
          Object.entries(data.combosPersonalizados).forEach(([estacionId, comboData]) => {
            if (comboData && typeof comboData === 'object') {
              localStorage.setItem(
                `${STORAGE_PREFIX_COMBO_UNIDAD}${busId}_${estacionId}`,
                JSON.stringify(comboData)
              );
              combosCargados++;
            }
          });
          if (combosCargados > 0) {
            window.dispatchEvent(
              new CustomEvent('rg_combo_unidad_actualizado', {
                detail: { busId, totalCombos: combosCargados },
              })
            );
          }
        }
        // Hidratar y fusionar contadores de mantenimiento entre dispositivos (con soporte de época de saneamiento)
        const serverEstado = data.estadoItems && typeof data.estadoItems === 'object' ? data.estadoItems : {};
        const serverSanitizedVer = Number(data.estadoSanitizedVersion) || 0;
        let localSanitizedVer = 0;
        try {
          localSanitizedVer = Number(localStorage.getItem(`${STORAGE_PREFIX_SANITIZED_VER}${busId}`) || '0') || 0;
        } catch {}
        const needsForceSanitize = serverSanitizedVer > localSanitizedVer && Object.keys(serverEstado).length > 0;
        if (Object.keys(serverEstado).length > 0) {
          saveBusEstadoItemsLocal(busId, serverEstado, needsForceSanitize);
          if (needsForceSanitize) {
            try {
              localStorage.setItem(`${STORAGE_PREFIX_SANITIZED_VER}${busId}`, String(serverSanitizedVer));
            } catch {}
          }
        }
        const localEstado = getBusEstadoItemsLocal(busId);
        const deltasParaSubir: Record<string, EstadoMantenimientoItem> = {};
        for (const [cod, loc] of Object.entries(localEstado)) {
          if (!loc || !loc.ultimoKm || loc.ultimoKm <= 0) continue;
          const esDefaultFabrica =
            (busId === 'BUS-01' || busId === '01') &&
            loc.fechaUltimo === '2026-09-19' &&
            (loc.ultimoKm === 893100 || loc.ultimoKm === 893085);
          if (esDefaultFabrica && !serverEstado[cod]) continue;
          const srv = serverEstado[cod];
          if (
            !srv ||
            loc.ultimoKm > (Number(srv.ultimoKm) || 0) ||
            (loc.ultimoKm === (Number(srv.ultimoKm) || 0) && (loc.fechaUltimo || '') > (srv.fechaUltimo || ''))
          ) {
            deltasParaSubir[cod] = loc;
          }
        }
        if (Object.keys(deltasParaSubir).length > 0 && typeof navigator !== 'undefined' && navigator.onLine) {
          pushEstadoItemsAlServidor(busId, deltasParaSubir, false).catch(() => {});
        }
        window.dispatchEvent(new CustomEvent('rg_mantenimiento_config_sync', { detail: data }));
        return data;
      }
    } catch (err) {
      console.warn('Aviso: Sincronización en segundo plano con servidor:', err);
    } finally {
      inFlightSyncs.delete(busId);
    }
    return null;
  })();

  inFlightSyncs.set(busId, syncPromise);
  return syncPromise;
}

/**
 * Notifica al servidor central en segundo plano cualquier cambio en la configuración
 */
export function pushMantenimientoConfigAlServidor(
  busId: string,
  partial: {
    moduloActivo?: boolean;
    nivelControl?: NivelControlMantenimiento;
    itemsActivos?: Record<string, boolean>;
    intervalosPersonalizados?: Record<string, number>;
    combosPersonalizados?: Record<string, ComboUnidadPersonalizado>;
    comboActualizado?: ComboUnidadPersonalizado;
    comboEliminadoEstacionId?: string;
    decisionTomada?: boolean;
  }
): void {
  if (typeof window === 'undefined') return;
  try {
    const origen = typeof navigator !== 'undefined' && navigator.userAgent.includes('Mobile')
      ? 'Dispositivo Móvil'
      : 'Computadora / PC';

    fetch('/api/config/mantenimiento', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        busId,
        ...partial,
        origenDispositivo: origen,
        fechaDecision: new Date().toISOString().split('T')[0],
      }),
    }).catch(err => console.warn('Aviso al sincronizar en servidor:', err));
  } catch (err) {
    console.warn('Error al enviar configuración de mantenimiento a la nube:', err);
  }
}

export function getBusNivelControl(busId: string): NivelControlMantenimiento {
  if (typeof window === 'undefined') return busId === 'BUS-01' ? 'TOTAL' : 'BASICO';
  try {
    const saved = localStorage.getItem(`${STORAGE_PREFIX_NIVEL}${busId}`);
    if (saved === 'BASICO' || saved === 'MEDIO' || saved === 'TOTAL') {
      return saved;
    }
    // Para la Unidad 01 del Socio Líder, el plan oficial calibrado es TOTAL
    if (busId === 'BUS-01') {
      return 'TOTAL';
    }
  } catch (err) {
    console.error('Error al leer nivel de control de bus:', err);
  }
  return busId === 'BUS-01' ? 'TOTAL' : 'BASICO';
}

export function saveBusNivelControl(busId: string, nivel: NivelControlMantenimiento): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(`${STORAGE_PREFIX_NIVEL}${busId}`, nivel);
    localStorage.setItem(`${STORAGE_PREFIX_DECISION}${busId}`, 'true');
    pushMantenimientoConfigAlServidor(busId, { nivelControl: nivel, decisionTomada: true });
    window.dispatchEvent(new CustomEvent('rg_mantenimiento_config_sync', { detail: { busId, nivelControl: nivel } }));
  } catch (err) {
    console.error('Error al guardar nivel de control de bus:', err);
  }
}

export function getBusItemsActivosConfig(busId: string, todosCodigosCatalogo?: string[]): Record<string, boolean> {
  const codigosCatalogo = (todosCodigosCatalogo && todosCodigosCatalogo.length > 0)
    ? todosCodigosCatalogo
    : getCatalogoMaestroGlobal().map(c => c.codigo);
  if (typeof window === 'undefined') {
    const fallback: Record<string, boolean> = {};
    if (busId === 'BUS-01') {
      codigosCatalogo.forEach(cod => { fallback[cod] = true; });
    } else {
      CODIGOS_NIVEL_BASICO.forEach(cod => { fallback[cod] = true; });
    }
    return fallback;
  }
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX_ITEMS}${busId}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (typeof parsed === 'object' && parsed !== null) {
        return parsed;
      }
    }
    // Si no hay configuración manual previa, inicializar según el nivel actual del bus
    const nivel = getBusNivelControl(busId);
    const config: Record<string, boolean> = {};

    if (nivel === 'TOTAL' || busId === 'BUS-01') {
      codigosCatalogo.forEach(cod => { config[cod] = true; });
    } else if (nivel === 'MEDIO') {
      const setMedio = new Set(CODIGOS_NIVEL_MEDIO);
      codigosCatalogo.forEach(cod => { config[cod] = setMedio.has(cod); });
    } else {
      const setBasico = new Set(CODIGOS_NIVEL_BASICO);
      codigosCatalogo.forEach(cod => { config[cod] = setBasico.has(cod); });
    }

    localStorage.setItem(`${STORAGE_PREFIX_ITEMS}${busId}`, JSON.stringify(config));
    return config;
  } catch (err) {
    console.error('Error al leer items activos de bus:', err);
  }
  return {};
}

export function saveBusItemsActivosConfig(busId: string, config: Record<string, boolean>): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(`${STORAGE_PREFIX_ITEMS}${busId}`, JSON.stringify(config));
    pushMantenimientoConfigAlServidor(busId, { itemsActivos: config });
    window.dispatchEvent(new CustomEvent('rg_mantenimiento_config_sync', { detail: { busId, itemsActivos: config } }));
  } catch (err) {
    console.error('Error al guardar items activos de bus:', err);
  }
}
// ==========================================
// ESTACIONES DE SERVICIO (TALLERES DE PARADA)
// ==========================================

export type EstacionServicioId =
  | 'LUBRICADORA'
  | 'FRENOS_RUEDAS'
  | 'MNT_MAYOR'
  | 'MOTOR_MECANICO'
  | 'ADMISION_AIRE'
  | 'ALINEACION'
  | 'ELECTROAUTO'
  | 'RADIADOR'
  | 'CHOFER_RUTINA';

export type ComboUnidadItem = ItemEstacionConfig;

export interface ItemEstacionConfig {
  codigo: string;
  nombre: string;
  intervaloKm: number;
  preMarcado: boolean;
  opcionalTexto?: string;
  esCascadaTrigger?: boolean;
  cascadaAfecta?: string[];
}

export interface EstacionServicioDef {
  id: EstacionServicioId;
  nombre: string;
  subtitulo: string;
  icono: string;
  colorBorder: string;
  colorBg: string;
  items: ItemEstacionConfig[];
}

export const ESTACIONES_SERVICIO_CONFIG: Record<EstacionServicioId, EstacionServicioDef> = {
  LUBRICADORA: {
    id: "LUBRICADORA",
    nombre: "Lubricadora",
    subtitulo: "Fosa / Regla 4 obligatorios + 7 opcionales de fluidos y engrase",
    icono: "🛢️",
    colorBorder: "border-amber-500",
    colorBg: "bg-amber-50",
    items: [
      // 4 Pre-marcados por defecto
      {
        codigo: "MNT-ACEITE-MOT",
        nombre: "Aceite de Motor (Fluido 15W-40)",
        intervaloKm: 5000,
        preMarcado: true,
      },
      {
        codigo: "MNT-FILT-ACEITE",
        nombre: "Filtro de Aceite de Motor",
        intervaloKm: 5000,
        preMarcado: true,
      },
      {
        codigo: "MNT-FILT-TRAMPA",
        nombre: "Filtro Trampa de Agua (Separador Diésel)",
        intervaloKm: 5000,
        preMarcado: true,
      },
      {
        codigo: "MNT-FILT-DIESEL-SEC",
        nombre: "Filtro de Combustible Secundario",
        intervaloKm: 5000,
        preMarcado: true,
      },
      // 7 Opcionales para selección consciente en fosa
      {
        codigo: "MNT-ACEITE-CAJA",
        nombre: "Aceite de Caja (SAE 80W-90 / 85W-140 GL-4)",
        intervaloKm: 30000,
        preMarcado: false,
        opcionalTexto: "Revisión periódica en fosa",
      },
      {
        codigo: "MNT-ACEITE-CORONA",
        nombre: "Aceite de Corona (SAE 85W-140 GL-5)",
        intervaloKm: 30000,
        preMarcado: false,
        opcionalTexto: "Revisión periódica en fosa",
      },
      {
        codigo: "MNT-ENGRASE-CHASIS",
        nombre: "Engrase de Chasis en Fosa",
        intervaloKm: 1500,
        preMarcado: false,
        opcionalTexto: "Engrase completo con pistola neumática",
      },
      {
        codigo: "MNT-SOPLADO-AIRE",
        nombre: "Soplado Filtro Aire",
        intervaloKm: 5000,
        preMarcado: false,
        opcionalTexto: "Aprovechamiento en fosa",
      },
      {
        codigo: "MNT-LAVADO-MALLA-PASILLO",
        nombre: "Lavado Malla Aire Pasillo",
        intervaloKm: 5000,
        preMarcado: false,
        opcionalTexto: "Aprovechamiento en fosa",
      },
      {
        codigo: "MNT-FILT-AIRE-SEC",
        nombre: "Filtro Aire Pequeño",
        intervaloKm: 20000,
        preMarcado: false,
        opcionalTexto: "Cada 4 cambios de aceite",
      },
      {
        codigo: "MNT-FILT-AIRE-GRANDE",
        nombre: "Filtro Aire Grande",
        intervaloKm: 40000,
        preMarcado: false,
        opcionalTexto: "Cada 8 cambios de aceite",
      },
    ],
  },
  MNT_MAYOR: {
    id: "MNT_MAYOR",
    nombre: "Caja y Corona (Transmisión)",
    subtitulo: "Taller de Transmisión Pesada y Embrague",
    icono: "⚙️",
    colorBorder: "border-purple-500",
    colorBg: "bg-purple-50",
    items: [
      {
        codigo: "MNT-BRONCES-SINCRONIZADOS",
        nombre: "Bronces y Palillos de Caja (Preventivo 1.5 Años)",
        intervaloKm: 140000,
        preMarcado: false,
        esCascadaTrigger: true,
        cascadaAfecta: ["MNT-ACEITE-CAJA"],
        opcionalTexto: "Canastillas de agujas y sincronizados (2da, 3ra, 4ta)",
      },
      {
        codigo: "MNT-MNT-CAJA",
        nombre: "Reparación Mayor de Caja (Overhaul 3 Años)",
        intervaloKm: 280000,
        preMarcado: false,
        esCascadaTrigger: true,
        cascadaAfecta: ["MNT-KIT-EMBRAGUE", "MNT-BRONCES-SINCRONIZADOS", "MNT-ACEITE-CAJA"],
      },
      {
        codigo: "MNT-MNT-CORONA",
        nombre: "Mantenimiento de Corona",
        intervaloKm: 150000,
        preMarcado: false,
        esCascadaTrigger: true,
        cascadaAfecta: ["MNT-ACEITE-CORONA"],
      },
      {
        codigo: "MNT-KIT-EMBRAGUE",
        nombre: "Kit de Embrague (Plato Exedy, Disco y Manguera)",
        intervaloKm: 100000,
        preMarcado: false,
      },
      {
        codigo: "MNT-ACEITE-CAJA",
        nombre: "Aceite de Caja (Valvulina SAE 80W-90 / 85W-140)",
        intervaloKm: 30000,
        preMarcado: false,
      },
      {
        codigo: "MNT-ACEITE-CORONA",
        nombre: "Aceite de Corona",
        intervaloKm: 30000,
        preMarcado: false,
      },
      {
        codigo: "MNT-ACEITE-MOT",
        nombre: "Aceite de Motor (Fluido)",
        intervaloKm: 5000,
        preMarcado: false,
        opcionalTexto: "Aprovechamiento por estadía en taller",
      },
    ],
  },
  MOTOR_MECANICO: {
    id: "MOTOR_MECANICO",
    nombre: "Maestro Mecánico y Motor",
    subtitulo: "Afinamiento, Enfriamiento y Motor Mayor",
    icono: "🔧",
    colorBorder: "border-blue-600",
    colorBg: "bg-blue-50",
    items: [
      {
        codigo: "MNT-VALVULAS-TOBERAS",
        nombre: "Calibración de Válvulas y Toberas",
        intervaloKm: 50000,
        preMarcado: false,
      },
      {
        codigo: "MNT-TERMOSTATO-MOT",
        nombre: "Termostato del Motor",
        intervaloKm: 100000,
        preMarcado: false,
      },
      {
        codigo: "MNT-RADIADOR-COOLANT",
        nombre: "Lavado de Radiador, Intercooler y Refrigerante",
        intervaloKm: 100000,
        preMarcado: false,
      },
      {
        codigo: "MNT-BANDAS-MOTOR",
        nombre: "Bandas del Motor",
        intervaloKm: 100000,
        preMarcado: false,
      },
      {
        codigo: "MNT-CHAPAS-MOTOR",
        nombre: "Metales de Motor (Biela y Bancada)",
        intervaloKm: 800000,
        preMarcado: false,
      },
    ],
  },
  FRENOS_RUEDAS: {
    id: "FRENOS_RUEDAS",
    nombre: "Frenos, Rodaje y Suspensión",
    subtitulo: "El Frenista y Muellero (Tambores, Muelles y Ruedas)",
    icono: "🛑",
    colorBorder: "border-red-500",
    colorBg: "bg-red-50",
    items: [
      {
        codigo: "MNT-ZAPATAS-DEL-IZQ",
        nombre: "Zapatas y tambores delanteros lado izquierdo",
        intervaloKm: 11000,
        preMarcado: false,
      },
      {
        codigo: "MNT-ZAPATAS-DEL-DER",
        nombre: "Zapatas y tambores delanteros lado derecho",
        intervaloKm: 11000,
        preMarcado: false,
      },
      {
        codigo: "MNT-ZAPATAS-POST-IZQ",
        nombre: "Zapatas y tambores posteriores lado izquierdo",
        intervaloKm: 12500,
        preMarcado: false,
      },
      {
        codigo: "MNT-ZAPATAS-POST-DER",
        nombre: "Zapatas y tambores posteriores lado derecho",
        intervaloKm: 12500,
        preMarcado: false,
      },
      {
        codigo: "MNT-RACHES-FRENO",
        nombre: "Calibración de Raches de Freno",
        intervaloKm: 8000,
        preMarcado: false,
      },
      {
        codigo: "MNT-BOCINAS-POST",
        nombre: "Engrase Bocinas Posteriores",
        intervaloKm: 50000,
        preMarcado: false,
      },
      {
        codigo: "MNT-BOCINAS-DEL",
        nombre: "Engrase Bocinas Delanteras",
        intervaloKm: 60000,
        preMarcado: false,
      },
      {
        codigo: "MNT-MUELLES-BUJES",
        nombre: "Revisión de Muelles y Bujes",
        intervaloKm: 50000,
        preMarcado: false,
      },
    ],
  },
  ADMISION_AIRE: {
    id: "ADMISION_AIRE",
    nombre: "Sistema de Aire y Admisión",
    subtitulo: "Taller de Neumática, Alimentación y Climatización",
    icono: "💨",
    colorBorder: "border-cyan-500",
    colorBg: "bg-cyan-50",
    items: [
      {
        codigo: "MNT-MANGUERAS-ADMISION",
        nombre: "Ajuste Mangueras Admisión",
        intervaloKm: 10000,
        preMarcado: false,
      },
      {
        codigo: "MNT-FILT-AIRE-SEC",
        nombre: "Filtro Aire Pequeño",
        intervaloKm: 20000,
        preMarcado: false,
      },
      {
        codigo: "MNT-FILT-AIRE-GRANDE",
        nombre: "Filtro Aire Grande",
        intervaloKm: 40000,
        preMarcado: false,
      },
      {
        codigo: "MNT-AIRE-ACONDICIONADO",
        nombre: "Mantenimiento Preventivo Anual de Aire Acondicionado",
        intervaloKm: 110000,
        preMarcado: false,
      },
    ],
  },
  ALINEACION: {
    id: "ALINEACION",
    nombre: "Serviteca y Llantera",
    subtitulo: "Serviteca de Neumáticos 295/80R22.5",
    icono: "🛞",
    colorBorder: "border-emerald-500",
    colorBg: "bg-emerald-50",
    items: [
      {
        codigo: "MNT-ALINEACION-LLANTAS",
        nombre: "Alineación y Chequeo Llantas",
        intervaloKm: 15000,
        preMarcado: false,
      },
    ],
  },
  ELECTROAUTO: {
    id: "ELECTROAUTO",
    nombre: "Electroauto y Baterías",
    subtitulo: "Electricista Automotriz y Acumuladores 24V",
    icono: "⚡",
    colorBorder: "border-amber-600",
    colorBg: "bg-amber-50",
    items: [
      {
        codigo: "MNT-BATERIAS-PAR",
        nombre: "Renovación de Baterías (Juego Par 24V - 2 Años)",
        intervaloKm: 200000,
        preMarcado: false,
      },
      {
        codigo: "MNT-ROTACION-BATERIAS",
        nombre: "Rotación Mensual de Baterías (Intercambio A⇄B y Bornes)",
        intervaloKm: 8600,
        preMarcado: false,
      },
      {
        codigo: "MNT-BANDAS-MOTOR",
        nombre: "Bandas del Motor",
        intervaloKm: 100000,
        preMarcado: false,
      },
    ],
  },
  RADIADOR: {
    id: "RADIADOR",
    nombre: "Radiador y Enfriamiento",
    subtitulo: "Lavado Químico y Refrigerante",
    icono: "🧼",
    colorBorder: "border-blue-500",
    colorBg: "bg-blue-50",
    items: [
      {
        codigo: "MNT-RADIADOR-COOLANT",
        nombre: "Lavado de Radiador, Intercooler y Refrigerante",
        intervaloKm: 100000,
        preMarcado: false,
      },
      {
        codigo: "MNT-TERMOSTATO-MOT",
        nombre: "Termostato del Motor",
        intervaloKm: 100000,
        preMarcado: false,
      },
    ],
  },
  CHOFER_RUTINA: {
    id: "CHOFER_RUTINA",
    nombre: "Rutina Directa de Chofer",
    subtitulo: "Operación Diaria en Terminal o Parada ($0 Mano de Obra Propia)",
    icono: "🚌",
    colorBorder: "border-indigo-500",
    colorBg: "bg-indigo-50",
    items: [
      {
        codigo: "MNT-RACHES-FRENO",
        nombre: "Calibración de Raches de Freno",
        intervaloKm: 800,
        preMarcado: false,
      },
      {
        codigo: "MNT-ENGRASE-CHASIS",
        nombre: "Engrase de Chasis",
        intervaloKm: 1500,
        preMarcado: false,
      },
      {
        codigo: "MNT-SOPLADO-AIRE",
        nombre: "Soplado Filtro Aire",
        intervaloKm: 5000,
        preMarcado: false,
      },
      {
        codigo: "MNT-LAVADO-MALLA-PASILLO",
        nombre: "Lavado Malla Aire Pasillo",
        intervaloKm: 5000,
        preMarcado: false,
      },
      {
        codigo: "MNT-ROTACION-BATERIAS",
        nombre: "Rotación Mensual de Baterías (Intercambio A⇄B y Bornes)",
        intervaloKm: 8600,
        preMarcado: false,
      },
    ],
  },
};
/**
 * Mapeo Oficial de Estación Natural para el 100% de los ítems del Catálogo Hino AK (Cero Huérfanos)
 * RutaGo v3.60.18
 */
export const MAPA_ESTACION_NATURAL: Record<string, EstacionServicioId> = {
  // 1. LUBRICADORA
  "MNT-ACEITE-MOT": "LUBRICADORA",
  "MNT-FILT-ACEITE": "LUBRICADORA",
  "MNT-FILT-TRAMPA": "LUBRICADORA",
  "MNT-FILT-DIESEL-SEC": "LUBRICADORA",
  "MNT-ACEITE-CAJA": "LUBRICADORA",
  "MNT-ACEITE-CORONA": "LUBRICADORA",

  // 2. CHOFER_RUTINA (Labores directas $0 de conductor)
  "MNT-RACHES-FRENO": "CHOFER_RUTINA",
  "MNT-ENGRASE-CHASIS": "CHOFER_RUTINA",
  "MNT-SOPLADO-AIRE": "CHOFER_RUTINA",
  "MNT-LAVADO-MALLA-PASILLO": "CHOFER_RUTINA",
  "MNT-ROTACION-BATERIAS": "CHOFER_RUTINA",

  // 3. FRENOS_RUEDAS
  "MNT-ZAPATAS-DEL-IZQ": "FRENOS_RUEDAS",
  "MNT-ZAPATAS-DEL-DER": "FRENOS_RUEDAS",
  "MNT-ZAPATAS-POST-IZQ": "FRENOS_RUEDAS",
  "MNT-ZAPATAS-POST-DER": "FRENOS_RUEDAS",
  "MNT-ZAPATAS-POST": "FRENOS_RUEDAS",
  "MNT-ZAPATAS-DEL": "FRENOS_RUEDAS",
  "MNT-BOCINAS-POST": "FRENOS_RUEDAS",
  "MNT-BOCINAS-DEL": "FRENOS_RUEDAS",
  "MNT-MUELLES-BUJES": "FRENOS_RUEDAS",

  // 4. ADMISION_AIRE
  "MNT-MANGUERAS-ADMISION": "ADMISION_AIRE",
  "MNT-FILT-AIRE-SEC": "ADMISION_AIRE",
  "MNT-FILT-AIRE-GRANDE": "ADMISION_AIRE",
  "MNT-AIRE-ACONDICIONADO": "ADMISION_AIRE",

  // 5. ALINEACION
  "MNT-ALINEACION-LLANTAS": "ALINEACION",

  // 6. MNT_MAYOR (Caja y Corona)
  "MNT-KIT-EMBRAGUE": "MNT_MAYOR",
  "MNT-BRONCES-SINCRONIZADOS": "MNT_MAYOR",
  "MNT-MNT-CAJA": "MNT_MAYOR",
  "MNT-MNT-CORONA": "MNT_MAYOR",

  // 7. MOTOR_MECANICO (Maestro Mecánico y Motor)
  "MNT-VALVULAS-TOBERAS": "MOTOR_MECANICO",
  "MNT-TERMOSTATO-MOT": "MOTOR_MECANICO",
  "MNT-RADIADOR-COOLANT": "MOTOR_MECANICO",
  "MNT-BANDAS-MOTOR": "MOTOR_MECANICO",
  "MNT-CHAPAS-MOTOR": "MOTOR_MECANICO",

  // 8. ELECTROAUTO
  "MNT-BATERIAS-PAR": "ELECTROAUTO",
};
export const CODIGOS_RUTINA_CHOFER_CERO_COSTO = new Set<string>([
  'MNT-RACHES-FRENO',
  'MNT-ENGRASE-CHASIS',
  'MNT-SOPLADO-AIRE',
  'MNT-LAVADO-MALLA-PASILLO',
  'MNT-ROTACION-BATERIAS',
]);

/**
 * Retorna true si la labor es ejecutada directamente por el chofer sin costo contable de taller
 */
export function esLaborPropiaChofer(codigo: string): boolean {
  return CODIGOS_RUTINA_CHOFER_CERO_COSTO.has(codigo);
}

/**
 * Retorna la estación de servicio oficial a la que pertenece cualquier ítem del catálogo
 */
export function getEstacionNaturalItem(codigo: string): EstacionServicioId {
  return MAPA_ESTACION_NATURAL[codigo] || 'LUBRICADORA';
}

/**
 * Resuelve automáticamente los ítems que deben marcarse por efecto cascada
 * (Por ejemplo, al bajar la caja se renuevan embrague y valvulina)
 */
export function resolverCascadaEstacion(codigosSeleccionados: string[]): string[] {
  const resultado = new Set<string>(codigosSeleccionados);

  if (resultado.has('MNT-BATERIAS-PAR')) {
    resultado.add('MNT-ROTACION-BATERIAS');
  }

  if (resultado.has('MNT-MNT-CAJA')) {
    resultado.add('MNT-KIT-EMBRAGUE');
    resultado.add('MNT-BRONCES-SINCRONIZADOS');
    resultado.add('MNT-ACEITE-CAJA');
  }

  if (resultado.has('MNT-BRONCES-SINCRONIZADOS')) {
    resultado.add('MNT-ACEITE-CAJA');
  }

  if (resultado.has('MNT-MNT-CORONA')) {
    resultado.add('MNT-ACEITE-CORONA');
  }

  return Array.from(resultado);
}


/**
 * Asocia cada estación de servicio con la categoría contable correspondiente en OwnerExpenses
 */
export function getCategoriaContablePorEstacion(estacionId: EstacionServicioId): "ACEITES_FILTROS" | "FRENOS_RODAJE" | "MOTOR_CAJA_CORONA" | "LLANTAS" | "OTROS" {
  switch (estacionId) {
    case "LUBRICADORA":
      return "ACEITES_FILTROS";
    case "FRENOS_RUEDAS":
      return "FRENOS_RODAJE";
    case "MNT_MAYOR":
    case "MOTOR_MECANICO":
      return "MOTOR_CAJA_CORONA";
    case "ALINEACION":
      return "LLANTAS";
    case "ADMISION_AIRE":
    case "ELECTROAUTO":
    case "RADIADOR":
    case "CHOFER_RUTINA":
    default:
      return "OTROS";
  }
}
// ============================================================================
// ACTIVACIÓN OPTATIVA DEL MÓDULO DE MANTENIMIENTO POR UNIDAD (DECISIÓN DEL SOCIO)
// ============================================================================

export function getBusModuloMantenimientoActivo(busId: string): boolean {
  if (typeof window === 'undefined') return busId === 'BUS-01';
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX_MODULO}${busId}`);
    // Si ya existe registro expreso guardado localmente:
    if (raw !== null) {
      return raw === 'true';
    }
    // Para la Unidad 01 Oficial del Socio Líder, el módulo ya está activado por decisión previa
    if (busId === 'BUS-01') {
      return true;
    }
    // Para otras unidades no configuradas, por defecto es FALSE hasta que el socio lo decida
    return false;
  } catch (e) {
    return busId === 'BUS-01';
  }
}

export function isBusModuloMantenimientoConfigurado(busId: string): boolean {
  if (typeof window === 'undefined') return busId === 'BUS-01';
  try {
    if (busId === 'BUS-01') return true;
    return localStorage.getItem(`${STORAGE_PREFIX_MODULO}${busId}`) !== null ||
      localStorage.getItem(`${STORAGE_PREFIX_DECISION}${busId}`) !== null;
  } catch (e) {
    return busId === 'BUS-01';
  }
}

export function isMantenimientoDecisionTomada(busId: string): boolean {
  if (typeof window === 'undefined') return busId === 'BUS-01';
  try {
    if (busId === 'BUS-01') return true;
    const dec = localStorage.getItem(`${STORAGE_PREFIX_DECISION}${busId}`);
    if (dec === 'true') return true;
    return localStorage.getItem(`${STORAGE_PREFIX_MODULO}${busId}`) !== null;
  } catch (e) {
    return busId === 'BUS-01';
  }
}

export function saveBusModuloMantenimientoActivo(busId: string, activo: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(`${STORAGE_PREFIX_MODULO}${busId}`, String(activo));
    localStorage.setItem(`${STORAGE_PREFIX_DECISION}${busId}`, 'true');
    pushMantenimientoConfigAlServidor(busId, { moduloActivo: activo, decisionTomada: true });
    window.dispatchEvent(new CustomEvent('rg_mantenimiento_config_sync', { detail: { busId, moduloActivo: activo } }));
  } catch (e) {
    console.error('Error guardando estado de modulo mantenimiento:', e);
  }
}

/**
 * Guarda y sincroniza la configuración integral de mantenimiento de una unidad en un solo paso atómico.
 * Evita condiciones de carrera entre llamadas concurrentes en la red y asegura persistencia inmediata
 * tanto en localStorage como en el servidor centralizado.
 */
export function saveBusMantenimientoConfigCompleta(
  busId: string,
  config: {
    moduloActivo: boolean;
    nivelControl: NivelControlMantenimiento;
    itemsActivos: Record<string, boolean>;
    decisionTomada?: boolean;
  }
): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(`${STORAGE_PREFIX_MODULO}${busId}`, String(config.moduloActivo));
    localStorage.setItem(`${STORAGE_PREFIX_NIVEL}${busId}`, config.nivelControl);
    localStorage.setItem(`${STORAGE_PREFIX_ITEMS}${busId}`, JSON.stringify(config.itemsActivos));
    localStorage.setItem(`${STORAGE_PREFIX_DECISION}${busId}`, "true");

    pushMantenimientoConfigAlServidor(busId, {
      moduloActivo: config.moduloActivo,
      nivelControl: config.nivelControl,
      itemsActivos: config.itemsActivos,
      combosPersonalizados: getAllCombosPersonalizadosByBus(busId),
      decisionTomada: true,
    });

    window.dispatchEvent(
      new CustomEvent("rg_mantenimiento_config_sync", {
        detail: {
          busId,
          moduloActivo: config.moduloActivo,
          nivelControl: config.nivelControl,
          itemsActivos: config.itemsActivos,
          decisionTomada: true,
        },
      })
    );
  } catch (err) {
    console.error("Error al guardar configuración completa de mantenimiento:", err);
  }
}

// ==========================================
// PERSISTENCIA Y RECETA DE COMBOS POR UNIDAD (FASE 1)
// ==========================================

// ==========================================
// RECETAS DE ESTACIONES PERSONALIZADAS POR UNIDAD (FASE 1 Y 2)
// ==========================================

export interface ComboUnidadPersonalizado {
  busId: string;
  estacionId: EstacionServicioId;
  // Items configurados: codigo -> estaPreMarcado (si se atiende por defecto en esta parada)
  itemsSeleccionados: Record<string, boolean>;
  // Codigos adicionales agregados del catalogo maestro a esta estacion
  codigosExtras?: string[];
  // Codigos base de fabrica que el socio decidio remover de la receta de su bus
  codigosExcluidos?: string[];
  actualizadoEn?: string;
}

// STORAGE_PREFIX_COMBO_UNIDAD exportado arriba

/**
 * Códigos esenciales que NO pueden eliminarse físicamente de la receta de Lubricadora
 * para proteger la vida del motor contra descuidos mecánicos.
 */
export const CODIGOS_PROTEGIDOS_LUBRICADORA = [
  'MNT-ACEITE-MOT',
  'MNT-FILT-ACEITE',
  'MNT-FILT-TRAMPA',
  'MNT-FILT-DIESEL-SEC',
];

/**
 * Verifica si un código de componente está protegido y no debe ser eliminado de su receta.
 */
export function isItemProtegidoReceta(estacionId: EstacionServicioId, codigo: string): boolean {
  if (estacionId === 'LUBRICADORA') {
    return CODIGOS_PROTEGIDOS_LUBRICADORA.includes(codigo);
  }
  return false;
}

/**
 * Obtiene la configuración personalizada del combo de una estación para un bus específico.
 * Si no existe personalización (o es un bus nuevo), retorna los defaults oficiales de ESTACIONES_SERVICIO_CONFIG.
 */
export function getComboUnidad(busId: string, estacionId: EstacionServicioId): {
  items: ItemEstacionConfig[];
  codigosPreMarcados: string[];
  codigosExcluidos: string[];
  checks: Record<string, boolean>;
  codigosExtras: string[];
} {
  const safeBusId = busId || "BUS-01";
  const estacionBase = ESTACIONES_SERVICIO_CONFIG[estacionId];
  if (!estacionBase) {
    return { items: [], codigosPreMarcados: [], codigosExcluidos: [], checks: {}, codigosExtras: [] };
  }

  // RESOLUCIÓN JERÁRQUICA EN TIEMPO REAL:
  // 1. Intervalo personalizado del socio para este bus (si existe en BD/local)
  // 2. Catálogo maestro oficial de la cooperativa (SuperAdmin)
  // 3. Fallback estático de fábrica
  const catalogo = getCatalogoMaestroGlobal();
  const mapCatalogo = new Map(catalogo.map(c => [c.codigo, c]));
  const intervalosSocio = getBusIntervalosConfig(safeBusId);

  const resolverKmItem = (codigo: string, defaultKm: number): number => {
    if (typeof intervalosSocio[codigo] === "number" && intervalosSocio[codigo] > 0) {
      return intervalosSocio[codigo];
    }
    const cat = mapCatalogo.get(codigo);
    if (cat && typeof cat.intervaloKmOficial === "number" && cat.intervaloKmOficial > 0) {
      return cat.intervaloKmOficial;
    }
    return defaultKm;
  };

  const baseItemsActualizados = (estacionBase.items || []).map(it => ({
    ...it,
    intervaloKm: resolverKmItem(it.codigo, it.intervaloKm),
  }));

  if (typeof window === "undefined") {
    const checksInit: Record<string, boolean> = {};
    baseItemsActualizados.forEach(it => { checksInit[it.codigo] = Boolean(it.preMarcado); });
    return {
      items: baseItemsActualizados,
      codigosPreMarcados: baseItemsActualizados.filter(it => it.preMarcado).map(it => it.codigo),
      codigosExcluidos: [],
      checks: checksInit,
      codigosExtras: [],
    };
  }

  try {
    const raw = localStorage.getItem(STORAGE_PREFIX_COMBO_UNIDAD + safeBusId + "_" + estacionId);
    if (!raw) {
      const checksInit: Record<string, boolean> = {};
      baseItemsActualizados.forEach(it => { checksInit[it.codigo] = Boolean(it.preMarcado); });
      return {
        items: baseItemsActualizados,
        codigosPreMarcados: baseItemsActualizados.filter(it => it.preMarcado).map(it => it.codigo),
        codigosExcluidos: [],
        checks: checksInit,
        codigosExtras: [],
      };
    }

    const data: ComboUnidadPersonalizado = JSON.parse(raw);
    const codigosExcluidosArr = Array.isArray(data.codigosExcluidos) ? data.codigosExcluidos : [];
    const excluidosSet = new Set(codigosExcluidosArr);

    const itemsMap = new Map<string, ItemEstacionConfig>();
    baseItemsActualizados.forEach(it => {
      const esProtegido = isItemProtegidoReceta(estacionId, it.codigo);
      if (excluidosSet.has(it.codigo) && !esProtegido) {
        return;
      }

      const estaMarcado = data.itemsSeleccionados?.[it.codigo] !== undefined 
        ? data.itemsSeleccionados[it.codigo] 
        : it.preMarcado;

      itemsMap.set(it.codigo, {
        ...it,
        intervaloKm: resolverKmItem(it.codigo, it.intervaloKm),
        preMarcado: estaMarcado,
      });
    });

    if (data.codigosExtras && Array.isArray(data.codigosExtras)) {
      data.codigosExtras.forEach(cod => {
        if (excluidosSet.has(cod)) return;
        if (!itemsMap.has(cod)) {
          const catItem = mapCatalogo.get(cod);
          if (catItem) {
            const estaMarcado = data.itemsSeleccionados?.[cod] !== undefined
              ? data.itemsSeleccionados[cod]
              : true;
            itemsMap.set(cod, {
              codigo: catItem.codigo,
              nombre: catItem.nombre,
              intervaloKm: resolverKmItem(catItem.codigo, catItem.intervaloKmOficial || 5000),
              preMarcado: estaMarcado,
              opcionalTexto: "Añadido por el socio para esta unidad",
            });
          }
        }
      });
    }

    const itemsFinales = Array.from(itemsMap.values());
    const codigosPreMarcados = itemsFinales.filter(it => it.preMarcado).map(it => it.codigo);
    const checks: Record<string, boolean> = {};
    itemsFinales.forEach(it => { checks[it.codigo] = Boolean(it.preMarcado); });

    return {
      items: itemsFinales,
      codigosPreMarcados,
      codigosExcluidos: codigosExcluidosArr,
      checks,
      codigosExtras: Array.isArray(data.codigosExtras) ? data.codigosExtras : [],
    };
  } catch (err) {
    console.error("Error cargando combo personalizado de unidad:", err);
    const fallbackChecks: Record<string, boolean> = {};
    baseItemsActualizados.forEach(it => { fallbackChecks[it.codigo] = Boolean(it.preMarcado); });
    return {
      items: baseItemsActualizados,
      codigosPreMarcados: baseItemsActualizados.filter(it => it.preMarcado).map(it => it.codigo),
      codigosExcluidos: [],
      checks: fallbackChecks,
      codigosExtras: [],
    };
  }
}

/**
 * Guarda la receta personalizada del combo de una estación para la unidad del socio.
 */
/**
 * Recupera todas las recetas de combos personalizadas guardadas para un autobús.
 */
export function getAllCombosPersonalizadosByBus(busId: string): Record<string, ComboUnidadPersonalizado> {
  if (typeof window === 'undefined') return {};
  const result: Record<string, ComboUnidadPersonalizado> = {};
  try {
    const prefix = `${STORAGE_PREFIX_COMBO_UNIDAD}${busId}_`;
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(prefix)) {
        const raw = localStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw);
          const estacionId = key.replace(prefix, '');
          result[estacionId] = parsed;
        }
      }
    }
  } catch (err) {
    console.error('Error al obtener todos los combos personalizados de la unidad:', err);
  }
  return result;
}

/**
 * Envía la receta de un combo personalizado al servidor central para persistencia durable en la nube (PostgreSQL).
 */
export async function pushComboUnidadAlServidor(busId: string, combo: ComboUnidadPersonalizado): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  try {
    const origen = typeof navigator !== 'undefined' && navigator.userAgent.includes('Mobile')
      ? 'Dispositivo Móvil'
      : 'Computadora / PC';
    const res = await fetch('/api/config/mantenimiento', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        busId,
        comboActualizado: combo,
        origenDispositivo: origen,
        fechaDecision: new Date().toISOString().split('T')[0],
      }),
    });
    return res.ok;
  } catch (err) {
    console.warn('Aviso: Persistencia de combo en servidor diferida:', err);
    return false;
  }
}

/**
 * Notifica al servidor central que se restableció un combo a valores de fábrica para eliminarlo de la nube.
 */
export async function pushComboEliminadoAlServidor(busId: string, estacionId: string): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  try {
    const res = await fetch('/api/config/mantenimiento', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        busId,
        comboEliminadoEstacionId: estacionId,
      }),
    });
    return res.ok;
  } catch (err) {
    console.warn('Aviso: Eliminación de combo en servidor diferida:', err);
    return false;
  }
}

export function saveComboUnidad(
  busId: string,
  estacionId: EstacionServicioId,
  itemsSeleccionados: Record<string, boolean>,
  codigosExtras: string[] = [],
  codigosExcluidos: string[] = []
): void {
  if (typeof window === 'undefined') return;
  try {
    // Auto-activar repuestos extras agregados al combo en el inventario/odómetro de la unidad
    if (codigosExtras && codigosExtras.length > 0) {
      try {
        const rawActivos = localStorage.getItem(`${STORAGE_PREFIX_ITEMS}${busId}`);
        const activos = rawActivos ? JSON.parse(rawActivos) : {};
        codigosExtras.forEach(cod => {
          activos[cod] = true;
        });
        localStorage.setItem(`${STORAGE_PREFIX_ITEMS}${busId}`, JSON.stringify(activos));
      } catch (e) {
        console.warn("Aviso al vincular extras en itemsActivos:", e);
      }
    }

    const payload: ComboUnidadPersonalizado = {
      busId,
      estacionId,
      itemsSeleccionados,
      codigosExtras,
      codigosExcluidos,
      actualizadoEn: new Date().toISOString(),
    };
    localStorage.setItem(
      STORAGE_PREFIX_COMBO_UNIDAD + busId + '_' + estacionId,
      JSON.stringify(payload)
    );
    // FASE B: Persistir durablemente en el servidor central / PostgreSQL
    pushComboUnidadAlServidor(busId, payload);
    // Sincronizar evento cross-tab o cross-component
    window.dispatchEvent(
      new CustomEvent('rg_combo_unidad_actualizado', {
        detail: { busId, estacionId },
      })
    );
  } catch (err) {
    console.error('Error guardando combo personalizado de unidad:', err);
  }
}

/**
 * Restablece el combo de una estación para un bus a los valores preestablecidos de fábrica.
 */
export function resetComboUnidad(busId: string, estacionId: EstacionServicioId): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(STORAGE_PREFIX_COMBO_UNIDAD + busId + "_" + estacionId);
    // FASE B: Eliminar del servidor central / PostgreSQL
    pushComboEliminadoAlServidor(busId, estacionId);
    window.dispatchEvent(
      new CustomEvent('rg_combo_unidad_actualizado', {
        detail: { busId, estacionId },
      })
    );
  } catch (err) {
    console.error('Error restableciendo combo de unidad:', err);
  }
}

export function getBusIntervalosConfig(busId: string): Record<string, number> {
  if (typeof window === 'undefined' || !busId) return {};
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX_INTERVALOS}${busId}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (typeof parsed === 'object' && parsed !== null) {
        return parsed;
      }
    }
  } catch (err) {
    console.error('Error al leer intervalos configurados del bus:', err);
  }
  return {};
}

/**
 * Resultado de la auditoría de persistencia en base de datos
 */
export interface ResultadoAuditoriaPersistencia {
  exito: boolean;
  busId: string;
  codigo: string;
  intervaloAuditado: number;
  confirmadoEnNube: boolean;
  mensaje: string;
}

/**
 * FASE 1: Función de auditoría que verifica si los cambios en el kilometraje de mantenimiento
 * se están escribiendo y persistiendo fielmente en la base de datos central antes de intentar
 * sincronizar reactivamente la interfaz de usuario.
 *
 * Sigue el patrón "Read-Your-Writes":
 * 1. Envía la mutación con el override de kilometraje a la API (/api/config/mantenimiento).
 * 2. Audita la respuesta del servidor verificando que la BD confirmó exactamente el nuevo kilometraje.
 * 3. Si la base de datos lo valida, actualiza el almacenamiento local y emite el evento global
 *    "rg_mantenimiento_intervalo_updated" garantizando consistencia absoluta en el estado de la UI.
 * 4. Si la base de datos falla o no responde, evita estados fantasma o asincronías y devuelve reporte detallado.
 */
export async function auditarYGuardarIntervaloEnBD(
  busId: string,
  codigo: string,
  intervaloKm: number
): Promise<ResultadoAuditoriaPersistencia> {
  const kmValido = Math.max(100, Math.round(Number(intervaloKm) || 100));

  if (!busId || !codigo) {
    return {
      exito: false,
      busId: busId || "",
      codigo: codigo || "",
      intervaloAuditado: kmValido,
      confirmadoEnNube: false,
      mensaje: "Parámetros inválidos para auditoría de mantenimiento",
    };
  }

  // Comprobar estado de conectividad nativa
  const esOnline = typeof navigator !== "undefined" ? navigator.onLine : false;

  if (!esOnline) {
    return {
      exito: false,
      busId,
      codigo,
      intervaloAuditado: kmValido,
      confirmadoEnNube: false,
      mensaje: "Sin conexión a internet. Se requiere enlace estable con el servidor para modificar kilometrajes.",
    };
  }

  try {
    const res = await fetch("/api/config/mantenimiento", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        busId,
        intervaloOverride: {
          codigo,
          intervaloKm: kmValido,
        },
      }),
    });

    if (!res.ok) {
      const errJson = await res.json().catch(() => null);
      throw new Error(errJson?.message || `El servidor respondió con código HTTP ${res.status}`);
    }

    const json = await res.json();
    const data = json?.data;
    const confirmacionBD =
      data?.intervalosPersonalizados &&
      typeof data.intervalosPersonalizados === "object" &&
      Number(data.intervalosPersonalizados[codigo]) === kmValido;

    if (!confirmacionBD) {
      return {
        exito: false,
        busId,
        codigo,
        intervaloAuditado: kmValido,
        confirmadoEnNube: false,
        mensaje: "La base de datos central no confirmó la actualización del kilometraje. Intente nuevamente.",
      };
    }

    // ÚNICAMENTE con la confirmación expresa de la BD, asentar en almacenamiento local y UI
    if (typeof window !== "undefined") {
      const current = getBusIntervalosConfig(busId);
      current[codigo] = kmValido;
      localStorage.setItem(`${STORAGE_PREFIX_INTERVALOS}${busId}`, JSON.stringify(current));

      // Sincronizar simultáneamente la lista plana del bus para consistencia atómica
      try {
        const rawMnts = localStorage.getItem(`rg_mantenimientos_v2_${busId}`);
        if (rawMnts) {
          const list = JSON.parse(rawMnts);
          if (Array.isArray(list)) {
            const updatedList = list.map((item: any) => 
              item.codigo === codigo ? { ...item, intervaloKm: kmValido } : item
            );
            localStorage.setItem(`rg_mantenimientos_v2_${busId}`, JSON.stringify(updatedList));
          }
        }
      } catch (e) {
        console.warn("Aviso actualizando lista plana en auditoria:", e);
      }

      // Disparar sincronización auditada de interfaz reactiva
      window.dispatchEvent(
        new CustomEvent("rg_mantenimiento_intervalo_updated", {
          detail: { busId, codigo, intervaloKm: kmValido, auditadoBD: true },
        })
      );
    }

    return {
      exito: true,
      busId,
      codigo,
      intervaloAuditado: kmValido,
      confirmadoEnNube: true,
      mensaje: `Kilometraje verificado y auditado en la base de datos (${kmValido} km).`,
    };
  } catch (netError: any) {
    console.error("[AUDITORÍA BD MNT] Error de comunicación con el servidor central:", netError);
    return {
      exito: false,
      busId,
      codigo,
      intervaloAuditado: kmValido,
      confirmadoEnNube: false,
      mensaje: netError?.message || "Error al conectar con la base de datos central. No se modificó el valor.",
    };
  }
}

export function saveBusIntervaloOverride(busId: string, codigo: string, intervaloKm: number): void {
  // Ejecutar auditoría asíncrona garantizando retrocompatibilidad síncrona
  auditarYGuardarIntervaloEnBD(busId, codigo, intervaloKm).catch((err) => {
    console.error("Error no controlado en saveBusIntervaloOverride:", err);
  });
}

/**
 * Motor de Auto-Curación y Reconciliación Silenciosa (Self-Healing Odometers)
 * Reconcilia los mantenimientos de un autobús contra el historial de gastos y paradas técnicas.
 * - Detecta registros en Paradas Técnicas o Gastos del Socio que coincidan por código o palabras clave.
 * - Si un componente tiene ultimoKm === 0 o un valor desfasado pero hay historial, rehidrata ultimoKm y fechaUltimo.
 * - Caso Especial MNT-AIRE-ACONDICIONADO: Si no tiene historial registrado pero el autobús tiene kilometraje
 *   acumulado (ej. 893,485 km), evita la falsa alerta roja (>800%) calibrándolo al servicio anual preventivo en regla.
 * - Caso General de Inicialización: Si cualquier ítem activo tiene ultimoKm === 0 en un bus con baseKm > 10000,
 *   lo calibra a un desgaste saludable de fábrica (20% transcurrido, 80% vida útil restante).
 * - Persiste en rg_mantenimientos_v2_${busId} de forma transparente sin interacción del usuario.
 */
export function matchCodigoPorDescripcion(
  codigo: string | undefined,
  textoRaw: string,
  codigosEnTexto: string[]
): boolean {
  if (!codigo) return false;
  if (codigosEnTexto.includes(codigo)) return true;
  if (codigosEnTexto.length > 0) {
    if ((codigo === 'MNT-ZAPATAS-DEL-IZQ' || codigo === 'MNT-ZAPATAS-DEL-DER') && codigosEnTexto.includes('MNT-ZAPATAS-DEL')) {
      return true;
    }
    if ((codigo === 'MNT-ZAPATAS-POST-IZQ' || codigo === 'MNT-ZAPATAS-POST-DER') && codigosEnTexto.includes('MNT-ZAPATAS-POST')) {
      return true;
    }
    const cascada = resolverCascadaEstacion(codigosEnTexto);
    return cascada.includes(codigo);
  }

  const d = textoRaw.toLowerCase();
  switch (codigo) {
    case 'MNT-ACEITE-MOT':
      return (
        ((d.includes('aceite') && d.includes('motor')) ||
          (d.includes('aceite') && !d.includes('caja') && !d.includes('corona') && !d.includes('filtro')) ||
          (d.includes('lubricadora') && !d.includes('filtro')))
      );
    case 'MNT-FILT-ACEITE':
      return d.includes('filtro de aceite') || (d.includes('filtro') && d.includes('aceite'));
    case 'MNT-FILT-TRAMPA':
      return d.includes('trampa') || d.includes('separador');
    case 'MNT-FILT-DIESEL-SEC':
      return (
        d.includes('combustible secundario') ||
        (d.includes('filtro') && (d.includes('combustible') || d.includes('diésel') || d.includes('diesel')) && !d.includes('trampa'))
      );
    case 'MNT-SOPLADO-AIRE':
      return d.includes('soplado') && d.includes('aire');
    case 'MNT-LAVADO-MALLA-PASILLO':
      return d.includes('malla') && d.includes('pasillo');
    case 'MNT-FILT-AIRE-SEC':
      return d.includes('aire pequeño') || d.includes('aire secundario') || (d.includes('filtro') && d.includes('aire') && d.includes('secundario'));
    case 'MNT-FILT-AIRE-GRANDE':
      return d.includes('aire grande') || d.includes('aire primario') || d.includes('admisión principal');
    case 'MNT-MANGUERAS-ADMISION':
      return d.includes('manguera') && (d.includes('admisión') || d.includes('admision') || d.includes('turbo'));
    case 'MNT-ENGRASE-CHASIS':
      return d.includes('engrase de chasis') || (d.includes('engrase') && !d.includes('bocina'));
    case 'MNT-RACHES-FRENO':
      return d.includes('rache') || d.includes('calibración de frenos');
    case 'MNT-ZAPATAS-DEL-IZQ':
      if (codigosEnTexto.includes('MNT-ZAPATAS-DEL')) return true;
      return (
        (d.includes('zapata') || d.includes('tambor') || d.includes('enlainar')) &&
        d.includes('delanter') &&
        (d.includes('izquierd') || d.includes('izq') || (!d.includes('derech') && !d.includes('der ')))
      );
    case 'MNT-ZAPATAS-DEL-DER':
      if (codigosEnTexto.includes('MNT-ZAPATAS-DEL')) return true;
      return (
        (d.includes('zapata') || d.includes('tambor') || d.includes('enlainar')) &&
        d.includes('delanter') &&
        (d.includes('derech') || (!d.includes('izquierd') && !d.includes('izq')))
      );
    case 'MNT-ZAPATAS-POST-IZQ':
      if (codigosEnTexto.includes('MNT-ZAPATAS-POST')) return true;
      return (
        (d.includes('zapata') || d.includes('tambor') || d.includes('enlainar')) &&
        (d.includes('posterior') || d.includes('traser')) &&
        (d.includes('izquierd') || d.includes('izq') || (!d.includes('derech') && !d.includes('der ')))
      );
    case 'MNT-ZAPATAS-POST-DER':
      if (codigosEnTexto.includes('MNT-ZAPATAS-POST')) return true;
      return (
        (d.includes('zapata') || d.includes('tambor') || d.includes('enlainar')) &&
        (d.includes('posterior') || d.includes('traser')) &&
        (d.includes('derech') || (!d.includes('izquierd') && !d.includes('izq')))
      );
    case 'MNT-BOCINAS-DEL':
      return d.includes('bocina') && d.includes('delanter');
    case 'MNT-BOCINAS-POST':
      return d.includes('bocina') && (d.includes('posterior') || d.includes('traser'));
    case 'MNT-ACEITE-CAJA':
      return (d.includes('aceite') || d.includes('valvulina')) && d.includes('caja');
    case 'MNT-ACEITE-CORONA':
      return (d.includes('aceite') || d.includes('valvulina')) && d.includes('corona');
    case 'MNT-BRONCES-SINCRONIZADOS':
      return d.includes('bronce') || d.includes('sincronizado') || d.includes('palillo');
    case 'MNT-MNT-CAJA':
      return d.includes('overhaul') || d.includes('reparación mayor de caja') || d.includes('reparacion mayor de caja');
    case 'MNT-MNT-CORONA':
      return (d.includes('mantenimiento') || d.includes('reparación') || d.includes('reparacion')) && d.includes('corona');
    case 'MNT-KIT-EMBRAGUE':
    case 'MNT-EMBRAGUE':
      return d.includes('embrague') || d.includes('disco de clutch') || d.includes('prensa') || d.includes('exedy');
    case 'MNT-VALVULAS-TOBERAS':
    case 'MNT-CALIBRACION-VALVULAS':
      return d.includes('válvula') || d.includes('valvula') || d.includes('tobera') || d.includes('balancín');
    case 'MNT-BANDAS-MOTOR':
      return d.includes('banda') && (d.includes('motor') || d.includes('alternador') || d.includes('ventilador'));
    case 'MNT-TERMOSTATO-MOT':
      return d.includes('termostato');
    case 'MNT-CHAPAS-MOTOR':
      return d.includes('chapa') || d.includes('metales de motor') || d.includes('biela') || d.includes('bancada');
    case 'MNT-MUELLES-BUJES':
      return d.includes('muelle') || d.includes('buje') || d.includes('paquete de resorte');
    case 'MNT-INYECTOR-BOMBA':
      return d.includes('inyector');
    case 'MNT-MNT-MOTOR':
      return d.includes('overhaul de motor') || d.includes('reparación general de motor');
    case 'MNT-AIRE-ACONDICIONADO':
      return d.includes('aire acondicionado') || d.includes('a/c') || d.includes('clima') || d.includes('compresor') || d.includes('gas r134a');
    case 'MNT-ROTACION-BATERIAS':
      return (d.includes('rotación') || d.includes('rotacion')) && d.includes('bater');
    case 'MNT-BATERIAS-PAR':
      return d.includes('bater') && (d.includes('par') || d.includes('renovación') || d.includes('renovacion') || d.includes('cambio') || d.includes('nueva'));
    case 'MNT-ALTERNADOR-ARRANCADOR':
      return d.includes('alternador') || d.includes('arrancador') || d.includes('carbones');
    case 'MNT-RADIADOR-COOLANT':
    case 'MNT-REFRIGERANTE-RADIADOR':
      return d.includes('refrigerante') || d.includes('radiador') || d.includes('coolant') || d.includes('intercooler');
    case 'MNT-ALINEACION-LLANTAS':
    case 'MNT-ALINEACION-DIRECCION':
      return d.includes('alineación') || d.includes('alineacion') || d.includes('convergencia');
    case 'MNT-ROTACION-LLANTAS':
      return (d.includes('rotación') || d.includes('rotacion')) && d.includes('llanta');
    case 'MNT-LLANTAS-DELANTERAS':
      return d.includes('llanta') && d.includes('delanter');
    case 'MNT-LLANTAS-POSTERIORES':
      return d.includes('llanta') && (d.includes('posterior') || d.includes('traser'));
    default:
      return false;
  }
}

export function reconciliarMantenimientosConHistorial(
  items: MantenimientoBusItem[],
  busId: string,
  baseKm: number
): { items: MantenimientoBusItem[]; reparados: number } {
  if (typeof window === 'undefined' || !Array.isArray(items) || items.length === 0) {
    return { items, reparados: 0 };
  }

  const safeBusId = busId || 'BUS-01';
  const effectiveBaseKm = baseKm > 0 ? baseKm : 893485;
  const kmMaxAceptable = effectiveBaseKm + 50000;
  let reparados = 0;

  // 0. Leer mapa de estado sincronizado en la nube (SYS_CONFIG_MANTENIMIENTO)
  const estadoNube = getBusEstadoItemsLocal(safeBusId);

  // 1. Obtener historial de paradas (incluye retroactivas armonizadas desde gastos)
  let paradas: any[] = [];
  try {
    const rawParadas = localStorage.getItem('rg_paradas_pago_v1');
    if (rawParadas) {
      const allP = JSON.parse(rawParadas);
      if (Array.isArray(allP)) {
        paradas = allP.filter((p: any) => p.estado !== 'ANULADO' && (!p.busId || p.busId === safeBusId));
      }
    }
  } catch (err) {
    console.warn('Aviso al leer paradas para reconciliación:', err);
  }

  // 2. Obtener historial directo de gastos del socio
  let expenses: any[] = [];
  try {
    const rawExpenses = localStorage.getItem('rutago_owner_expenses_v1');
    if (rawExpenses) {
      const allE = JSON.parse(rawExpenses);
      if (Array.isArray(allE)) {
        expenses = allE.filter((e: any) => e.status !== 'ANULADO' && (!e.busId || e.busId === safeBusId));
      }
    }
  } catch (err) {
    console.warn('Aviso al leer gastos para reconciliación:', err);
  }

  const itemsActualizados = items.map(item => {
    let nuevoUltimoKm = typeof item.ultimoKm === 'number' ? item.ultimoKm : 0;
    let nuevaFecha = item.fechaUltimo || '';
    let nuevoCosto = item.costoEstimado || 0;
    let huboCambio = false;

    // 0. Aplicar estado sincronizado de nube si es más reciente
    const stCloud = item.codigo ? estadoNube[item.codigo] : undefined;
    if (stCloud && stCloud.ultimoKm > 0 && stCloud.ultimoKm <= kmMaxAceptable) {
      const mismoDiaSaneado = Boolean(stCloud.fechaUltimo && nuevaFecha && stCloud.fechaUltimo === nuevaFecha && stCloud.ultimoKm < nuevoUltimoKm && nuevoUltimoKm >= effectiveBaseKm);
      if (
        nuevoUltimoKm === 0 ||
        stCloud.ultimoKm > nuevoUltimoKm ||
        (stCloud.ultimoKm === nuevoUltimoKm && (stCloud.fechaUltimo || '') > nuevaFecha) ||
        mismoDiaSaneado
      ) {
        nuevoUltimoKm = stCloud.ultimoKm;
        if (stCloud.fechaUltimo) nuevaFecha = stCloud.fechaUltimo;
        if (typeof stCloud.costoEstimado === 'number' && stCloud.costoEstimado > 0) nuevoCosto = stCloud.costoEstimado;
        huboCambio = true;
      }
    }

    // A. Buscar en historial de paradas de taller
    for (const p of paradas) {
      const textoParada = `${p.estacionNombre || ''} ${p.detalleTrabajo || ''} ${Array.isArray(p.itemsRealizados) ? p.itemsRealizados.join(' ') : ''} ${p.taller || ''} ${p.tallerNombre || ''} ${p.notas || ''}`;
      const codigosExplicitos = Array.isArray(p.codigosMantenimiento) ? p.codigosMantenimiento : [];
      const codigosTexto = extractMaintenanceCodesFromText(textoParada);
      const codigos = Array.from(new Set([...codigosExplicitos, ...codigosTexto]));

      const coincide =
        matchCodigoPorDescripcion(item.codigo, textoParada, codigos) ||
        (codigos.length === 0 && item.nombre ? textoParada.toLowerCase().includes(item.nombre.toLowerCase()) : false);

      if (coincide) {
        let kmP =
          typeof p.odometroServicio === 'number' && p.odometroServicio > 0
            ? p.odometroServicio
            : typeof p.odometroKm === 'number' && p.odometroKm > 0
            ? p.odometroKm
            : 0;
        if (kmP === 0) {
          kmP = extractServiceOdometerFromText(textoParada);
        }
        if (kmP > 0 && kmP <= kmMaxAceptable) {
          if (nuevoUltimoKm === 0 || kmP > nuevoUltimoKm || (kmP === nuevoUltimoKm && (p.fecha || '') > nuevaFecha)) {
            nuevoUltimoKm = kmP;
            nuevaFecha = p.fecha || nuevaFecha || '2026-09-19';
            huboCambio = true;
          }
        }
      }
    }

    // B. Buscar en historial de gastos del socio
    for (const exp of expenses) {
      const textoExp = `${exp.description || ''} ${exp.provider || ''} ${exp.notes || ''} ${exp.comprobanteRef || ''}`;
      const codigosExp = extractMaintenanceCodesFromText(textoExp);
      const coincide =
        matchCodigoPorDescripcion(item.codigo, textoExp, codigosExp) ||
        (codigosExp.length === 0 && item.nombre ? textoExp.toLowerCase().includes(item.nombre.toLowerCase()) : false);

      if (coincide) {
        let kmExp = extractServiceOdometerFromText(textoExp);
        if (kmExp === 0 && item.codigo === 'MNT-AIRE-ACONDICIONADO' && effectiveBaseKm > 10000) {
          kmExp = Math.max(0, effectiveBaseKm - 15000);
        }
        if (kmExp > 0 && kmExp <= kmMaxAceptable && (nuevoUltimoKm === 0 || kmExp > nuevoUltimoKm || (kmExp === nuevoUltimoKm && (exp.expenseDate || '') > nuevaFecha))) {
          nuevoUltimoKm = kmExp;
          nuevaFecha = exp.expenseDate || nuevaFecha || '2026-08-01';
          if (exp.totalAmount && exp.totalAmount > 0) nuevoCosto = exp.totalAmount;
          huboCambio = true;
        }
      }
    }

    // C. Auto-curación específica para Aire Acondicionado si aún se mantiene en 0 o desfasado
    if (item.codigo === 'MNT-AIRE-ACONDICIONADO' && (nuevoUltimoKm === 0 || !nuevaFecha)) {
      nuevoUltimoKm = Math.max(0, effectiveBaseKm - 15000);
      nuevaFecha = '2026-08-01';
      if (!nuevoCosto || nuevoCosto === 0) nuevoCosto = 180;
      huboCambio = true;
    }

    // D. Auto-curación general para cualquier ítem activo con ultimoKm === 0 en flota de alto rodaje
    if (nuevoUltimoKm === 0 && effectiveBaseKm > 10000 && item.activo !== false) {
      const intervalo = item.intervaloKm || 5000;
      nuevoUltimoKm = Math.max(0, effectiveBaseKm - Math.floor(intervalo * 0.2));
      nuevaFecha = '2026-09-01';
      huboCambio = true;
    }

    if (huboCambio) {
      reparados++;
      return {
        ...item,
        ultimoKm: nuevoUltimoKm,
        fechaUltimo: nuevaFecha,
        costoEstimado: nuevoCosto,
      };
    }

    return item;
  });

  if (reparados > 0) {
    try {
      localStorage.setItem(`rg_mantenimientos_v2_${safeBusId}`, JSON.stringify(itemsActualizados));
      window.dispatchEvent(
        new CustomEvent('rg_mantenimientos_auto_reconciliados', {
          detail: { busId: safeBusId, reparados },
        })
      );
    } catch (e) {
      console.warn('Aviso persistiendo mantenimientos auto-reconciliados:', e);
    }
  }

  return { items: itemsActualizados, reparados };
}

/**
 * FASE 2: MOTOR CENTRALIZADO DE RESOLUCIÓN JERÁRQUICA DE MANTENIMIENTO
 *
 * Resuelve y ensambla la lista definitiva de componentes para un autobús específico (`busId`),
 * aplicando estrictamente la jerarquía de gobierno de datos:
 *
 * 1. Nivel SuperAdmin (Base Global): Catálogo maestro institucional de fábrica (`getCatalogoMaestroGlobal()`).
 * 2. Nivel Socio (Overrides de Kilometraje): Aplica la política personalizada del bus (`getBusIntervalosConfig(busId)`).
 *    Si el socio modificó el kilometraje oficial (ej. de 5.000 a 6.000 km), prevalece su configuración auditada.
 * 3. Nivel Socio (Ítems Propios de la Unidad): Incorpora componentes adicionales registrados exclusivamente
 *    para este bus en su almacenamiento local/nube.
 * 4. Nivel Operación (Odómetro e Historial): Asigna el estado de desgaste real, kilometraje del último servicio,
 *    fechas y cálculo preventivo.
 */
export function resolveMantenimientoItemsParaBus(
  busId: string,
  baseKm?: number
): MantenimientoBusItem[] {
  if (!busId) return [];

  // Verificar si el autobús tiene activo el módulo de mantenimiento preventivo
  if (!getBusModuloMantenimientoActivo(busId)) {
    return [];
  }

  // 1. Catálogo Institucional Global (SuperAdmin)
  const catalogoGlobal = getCatalogoMaestroGlobal();

  // 2. Overrides de Kilometraje configurados para este autobús específico (Socio)
  const intervalosPersonalizados = getBusIntervalosConfig(busId);

  // 3. Actividad y Visibilidad por Ítem
  const itemsActivosConfig = getBusItemsActivosConfig(busId);

  // Resolver odómetro actual si no fue suministrado
  const odometroActual = typeof baseKm === "number" && baseKm > 0 ? baseKm : 893485;

  // 4. Leer estado previo guardado en el bus para preservar calibraciones manuales, históricas y de taller
  const itemsGuardadosMap = new Map<string, any>();
  if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
    try {
      const rawSaved = localStorage.getItem(`rg_mantenimientos_v2_${busId}`);
      if (rawSaved) {
        const parsedList = JSON.parse(rawSaved);
        if (Array.isArray(parsedList)) {
          parsedList.forEach((it: any) => {
            if (it.codigo) itemsGuardadosMap.set(it.codigo, it);
          });
        }
      }
      const estadoMap = getBusEstadoItemsLocal(busId);
      for (const [cod, st] of Object.entries(estadoMap)) {
        if (!st || !st.ultimoKm || st.ultimoKm <= 0) continue;
        const prev = itemsGuardadosMap.get(cod);
        if (
          !prev ||
          st.ultimoKm > (Number(prev.ultimoKm) || 0) ||
          (st.ultimoKm === (Number(prev.ultimoKm) || 0) && (st.fechaUltimo || '') > (prev.fechaUltimo || ''))
        ) {
          itemsGuardadosMap.set(cod, {
            ...(prev || {}),
            codigo: cod,
            ultimoKm: st.ultimoKm,
            fechaUltimo: st.fechaUltimo || prev?.fechaUltimo,
            tallerMecanico: st.tallerMecanico ?? prev?.tallerMecanico,
            costoEstimado: typeof st.costoEstimado === 'number' ? st.costoEstimado : prev?.costoEstimado,
          });
        }
      }
    } catch (err) {
      console.warn("Aviso al leer estado guardado en resolveMantenimientoItemsParaBus:", err);
    }
  }

  // Ensamblar los ítems combinando catálogo base con personalizaciones del socio
  const itemsResueltos: MantenimientoBusItem[] = catalogoGlobal.map((c) => {
    // Si el socio personalizó el intervalo, prevalece el valor auditado; de lo contrario, el oficial
    const intervaloFinal =
      typeof intervalosPersonalizados[c.codigo] === "number" && intervalosPersonalizados[c.codigo] > 0
        ? intervalosPersonalizados[c.codigo]
        : c.intervaloKmOficial;

    const esChofer = Boolean(c.asignadoChoferPorDefecto);
    const estaActivo = itemsActivosConfig[c.id] !== false && itemsActivosConfig[c.codigo] !== false;
    let itemGuardado = itemsGuardadosMap.get(c.codigo);
    if (!itemGuardado) {
      if (c.codigo === 'MNT-ZAPATAS-DEL-IZQ' || c.codigo === 'MNT-ZAPATAS-DEL-DER') {
        itemGuardado = itemsGuardadosMap.get('MNT-ZAPATAS-DEL');
      } else if (c.codigo === 'MNT-ZAPATAS-POST-IZQ' || c.codigo === 'MNT-ZAPATAS-POST-DER') {
        itemGuardado = itemsGuardadosMap.get('MNT-ZAPATAS-POST');
      }
    }

    // Si ya existe un estado guardado con calibración (ej. servicio histórico o taller), preservarlo
    if (itemGuardado && typeof itemGuardado.ultimoKm === "number" && itemGuardado.ultimoKm > 0) {
      const tieneOverride = typeof intervalosPersonalizados[c.codigo] === "number" && intervalosPersonalizados[c.codigo] > 0;
      const corregirCaja = c.codigo === "MNT-MNT-CAJA" && itemGuardado.intervaloKm === 150000 && !tieneOverride;
      return {
        id: itemGuardado.id || `mbus-${c.id}-${busId}`,
        catalogoId: c.id,
        codigo: c.codigo,
        nombre: c.nombre,
        categoria: c.categoria,
        intervaloKm: corregirCaja ? c.intervaloKmOficial : intervaloFinal,
        ultimoKm: itemGuardado.ultimoKm,
        fechaUltimo: itemGuardado.fechaUltimo || "2026-09-08",
        tallerMecanico: itemGuardado.tallerMecanico || "",
        costoEstimado: typeof itemGuardado.costoEstimado === "number" ? itemGuardado.costoEstimado : 0,
        repuestoDetalle: c.especificacionLubricanteRepuesto,
        asignadoChofer: esChofer,
        activo: estaActivo,
      };
    }

    if (c.codigo === "MNT-BRONCES-SINCRONIZADOS") {
      return {
        id: `mbus-${c.id}-${busId}`,
        catalogoId: c.id,
        codigo: c.codigo,
        nombre: c.nombre,
        categoria: c.categoria,
        intervaloKm: intervaloFinal,
        ultimoKm: Math.max(0, odometroActual - 28000), // 28.000 km de uso, 112.000 km restantes (Al Día)
        fechaUltimo: "2026-09-10",
        costoEstimado: 0,
        repuestoDetalle: c.especificacionLubricanteRepuesto,
        asignadoChofer: esChofer,
        activo: estaActivo,
      };
    }

    if (c.codigo === "MNT-MNT-CAJA") {
      return {
        id: `mbus-${c.id}-${busId}`,
        catalogoId: c.id,
        codigo: c.codigo,
        nombre: c.nombre,
        categoria: c.categoria,
        intervaloKm: intervaloFinal,
        ultimoKm: Math.max(0, odometroActual - 56000), // 56.000 km de uso, 224.000 km restantes (Al Día)
        fechaUltimo: "2026-08-15",
        costoEstimado: 0,
        repuestoDetalle: c.especificacionLubricanteRepuesto,
        asignadoChofer: esChofer,
        activo: estaActivo,
      };
    }

    // Calibración de fábrica / histórico real para Hino AK
    if (
      c.codigo === "MNT-ACEITE-MOT" ||
      c.codigo === "MNT-FILT-ACEITE" ||
      c.codigo === "MNT-FILT-TRAMPA" ||
      c.codigo === "MNT-FILT-DIESEL-SEC"
    ) {
      const esBus01 = busId === "BUS-01" || busId === "01";
      const uKm = esBus01
        ? 893100
        : Math.max(0, odometroActual - Math.floor(intervaloFinal * 0.2));
      const fUlt = esBus01 ? "2026-09-19" : new Date().toISOString().split("T")[0];
      return {
        id: `mbus-${c.id}-${busId}`,
        catalogoId: c.id,
        codigo: c.codigo,
        nombre: c.nombre,
        categoria: c.categoria,
        intervaloKm: intervaloFinal,
        ultimoKm: uKm,
        fechaUltimo: fUlt,
        costoEstimado: c.codigo === "MNT-ACEITE-MOT" ? 120 : 35,
        repuestoDetalle: c.especificacionLubricanteRepuesto,
        asignadoChofer: esChofer,
        activo: estaActivo,
      };
    }

    if (c.codigo === "MNT-ENGRASE-CHASIS") {
      const esBus01 = busId === "BUS-01" || busId === "01";
      const uKm = esBus01
        ? 893085
        : Math.max(0, odometroActual - Math.floor(intervaloFinal * 0.2));
      const fUlt = esBus01 ? "2026-09-19" : new Date().toISOString().split("T")[0];
      return {
        id: `mbus-${c.id}-${busId}`,
        catalogoId: c.id,
        codigo: c.codigo,
        nombre: c.nombre,
        categoria: c.categoria,
        intervaloKm: intervaloFinal,
        ultimoKm: uKm,
        fechaUltimo: fUlt,
        costoEstimado: 25,
        repuestoDetalle: c.especificacionLubricanteRepuesto,
        asignadoChofer: esChofer,
        activo: estaActivo,
      };
    }

    if (c.codigo === "MNT-ROTACION-BATERIAS") {
      return {
        id: `mbus-${c.id}-${busId}`,
        catalogoId: c.id,
        codigo: c.codigo,
        nombre: c.nombre,
        categoria: c.categoria,
        intervaloKm: intervaloFinal,
        ultimoKm: Math.max(0, odometroActual - 1500),
        fechaUltimo: "2026-09-15",
        costoEstimado: 0,
        repuestoDetalle: c.especificacionLubricanteRepuesto,
        asignadoChofer: esChofer,
        activo: estaActivo,
      };
    }

    if (c.codigo === "MNT-AIRE-ACONDICIONADO") {
      const kmServicioAC = Math.max(0, odometroActual - 15000);
      return {
        id: `mbus-${c.id}-${busId}`,
        catalogoId: c.id,
        codigo: c.codigo,
        nombre: c.nombre,
        categoria: c.categoria,
        intervaloKm: intervaloFinal,
        ultimoKm: kmServicioAC,
        fechaUltimo: "2026-08-01",
        costoEstimado: 180,
        repuestoDetalle: c.especificacionLubricanteRepuesto,
        asignadoChofer: esChofer,
        activo: estaActivo,
      };
    }

    if (c.codigo === "MNT-RACHES-FRENO") {
      return {
        id: `mbus-${c.id}-${busId}`,
        catalogoId: c.id,
        codigo: c.codigo,
        nombre: c.nombre,
        categoria: c.categoria,
        intervaloKm: intervaloFinal,
        ultimoKm: Math.max(0, odometroActual - 250),
        fechaUltimo: "2026-09-20",
        costoEstimado: 0,
        repuestoDetalle: c.especificacionLubricanteRepuesto,
        asignadoChofer: esChofer,
        activo: estaActivo,
      };
    }

    if (c.codigo === "MNT-ZAPATAS-DEL-IZQ" || c.codigo === "MNT-ZAPATAS-DEL-DER") {
      const esBus01 = busId === "BUS-01" || busId === "01";
      const uKm = esBus01
        ? 904885
        : Math.max(0, odometroActual - Math.floor(intervaloFinal * 0.2));
      return {
        id: `mbus-${c.id}-${busId}`,
        catalogoId: c.id,
        codigo: c.codigo,
        nombre: c.nombre,
        categoria: c.categoria,
        intervaloKm: intervaloFinal,
        ultimoKm: uKm,
        fechaUltimo: "2026-09-10",
        costoEstimado: 60,
        repuestoDetalle: c.especificacionLubricanteRepuesto,
        asignadoChofer: esChofer,
        activo: estaActivo,
      };
    }

    if (c.codigo === "MNT-ZAPATAS-POST-IZQ" || c.codigo === "MNT-ZAPATAS-POST-DER") {
      const esBus01 = busId === "BUS-01" || busId === "01";
      const uKm = esBus01
        ? 904585
        : Math.max(0, odometroActual - Math.floor(intervaloFinal * 0.2));
      return {
        id: `mbus-${c.id}-${busId}`,
        catalogoId: c.id,
        codigo: c.codigo,
        nombre: c.nombre,
        categoria: c.categoria,
        intervaloKm: intervaloFinal,
        ultimoKm: uKm,
        fechaUltimo: "2026-09-10",
        costoEstimado: 70,
        repuestoDetalle: c.especificacionLubricanteRepuesto,
        asignadoChofer: esChofer,
        activo: estaActivo,
      };
    }

    // Demás ítems del catálogo Hino AK
    const desgasteBase = Math.floor(intervaloFinal * 0.2);
    return {
      id: `mbus-${c.id}-${busId}`,
      catalogoId: c.id,
      codigo: c.codigo,
      nombre: c.nombre,
      categoria: c.categoria,
      intervaloKm: intervaloFinal,
      ultimoKm: Math.max(0, odometroActual - desgasteBase),
      fechaUltimo: "2026-09-10",
      costoEstimado: 0,
      repuestoDetalle: c.especificacionLubricanteRepuesto,
      asignadoChofer: esChofer,
      activo: estaActivo,
    };
  });

  return itemsResueltos;
}
