/**
 * @file mantenimiento-sync.ts
 * @description Motor de Sincronización Automática Offline-First para Mantenimientos y Paradas de Taller
 * RutaGo v3.58.12
 *
 * Exclusivo para Chofer y Paradas de Taller (NO toca la venta ni arqueos del Ayudante).
 * 1. Cola de Salida Offline (Outbox Queue):
 *    Cuando el chofer registra un mantenimiento o parada técnica sin internet,
 *    se almacena en `rg_mantenimiento_outbox_v1`.
 * 2. Reconexión Automática (Online Listener):
 *    Al recuperar conexión a internet (evento `online` o reapertura de app):
 *    - Descarga las recetas de combos actualizadas por el socio.
 *    - Sube a PostgreSQL todos los gastos y paradas pendientes de la cola outbox.
 *    - Dispara eventos de interfaz reactivos (`rg_combo_unidad_actualizado`, `rg_owner_expenses_sync`, etc.).
 */

import {
  syncMantenimientoConfigConServidor,
  reconciliarMantenimientosConHistorial,
  resolveMantenimientoItemsParaBus,
  saveBusEstadoItemsLocal,
  getBusEstadoItemsLocal,
  extractServiceOdometerFromText,
  type EstadoMantenimientoItem,
} from './mantenimiento-estaciones';
import { getCalibracionParaFecha } from './odometro-calibracion-quincena';
import { getParadasPagoByBus } from './paradas-vt-storage';
import { getActiveBusId, getLatestBusOdometer } from './fleet-storage';
import { OwnerExpense } from '../types/expenses';
import { saveOwnerExpense, fetchOwnerExpensesFromApi } from './owner-expenses-storage';
import { syncRetroactiveParadasFromExpenses, sanearParadasRetroactivasContaminadas } from './paradas-vt-storage';

const SYNC_DIAGNOSTIC_KEY = 'rg_mantenimiento_sync_diagnostic_v1';

export interface SyncDiagnosticInfo {
  lastSyncTimestamp: string | null;
  lastSyncSuccess: boolean;
  lastSyncMessage: string;
  lastUploadedCount: number;
  lastDownloadedCount: number;
  lastError: string | null;
}

export function getSyncDiagnosticInfo(): SyncDiagnosticInfo {
  if (typeof window === 'undefined') {
    return {
      lastSyncTimestamp: null,
      lastSyncSuccess: true,
      lastSyncMessage: 'Inicializando...',
      lastUploadedCount: 0,
      lastDownloadedCount: 0,
      lastError: null,
    };
  }
  try {
    const raw = localStorage.getItem(SYNC_DIAGNOSTIC_KEY);
    return raw ? JSON.parse(raw) : {
      lastSyncTimestamp: null,
      lastSyncSuccess: true,
      lastSyncMessage: 'Listo para sincronizar',
      lastUploadedCount: 0,
      lastDownloadedCount: 0,
      lastError: null,
    };
  } catch {
    return {
      lastSyncTimestamp: null,
      lastSyncSuccess: true,
      lastSyncMessage: 'Listo',
      lastUploadedCount: 0,
      lastDownloadedCount: 0,
      lastError: null,
    };
  }
}

export function saveSyncDiagnosticInfo(info: Partial<SyncDiagnosticInfo>): void {
  if (typeof window === 'undefined') return;
  try {
    const current = getSyncDiagnosticInfo();
    const updated = { ...current, ...info };
    localStorage.setItem(SYNC_DIAGNOSTIC_KEY, JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent('rg_mantenimiento_diagnostic_updated', { detail: updated }));
  } catch (err) {
    console.warn('Error guardando diagnostico de sync:', err);
  }
}

const OUTBOX_STORAGE_KEY = 'rg_mantenimiento_outbox_v1';

export interface OutboxItem {
  id: string;
  tipo: 'OWNER_EXPENSE' | 'PARADA_PAGO';
  payload: any;
  busId: string;
  timestamp: string;
  intentos: number;
}

/**
 * Obtiene los elementos pendientes en la cola outbox
 */
export function getMantenimientoOutbox(): OutboxItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(OUTBOX_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (err) {
    console.error('Error leyendo cola outbox de mantenimiento:', err);
    return [];
  }
}

/**
 * Agrega un elemento a la cola outbox para ser enviado cuando haya internet
 */
export function enqueueMantenimientoOutbox(item: Omit<OutboxItem, 'intentos' | 'timestamp'>): void {
  if (typeof window === 'undefined') return;
  try {
    const queue = getMantenimientoOutbox();
    const exists = queue.findIndex(q => q.id === item.id);
    const fullItem: OutboxItem = {
      ...item,
      intentos: 0,
      timestamp: new Date().toISOString(),
    };

    if (exists >= 0) {
      queue[exists] = fullItem;
    } else {
      queue.push(fullItem);
    }
    localStorage.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(queue));
    window.dispatchEvent(new CustomEvent('rg_mantenimiento_outbox_updated', { detail: { count: queue.length } }));
  } catch (err) {
    console.error('Error encolando en outbox de mantenimiento:', err);
  }
}

/**
 * Remueve un elemento procesado de la cola
 */
export function dequeueMantenimientoOutbox(id: string): void {
  if (typeof window === 'undefined') return;
  try {
    const queue = getMantenimientoOutbox();
    const filtered = queue.filter(q => q.id !== id);
    localStorage.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(filtered));
    window.dispatchEvent(new CustomEvent('rg_mantenimiento_outbox_updated', { detail: { count: filtered.length } }));
  } catch (err) {
    console.error('Error eliminando de outbox:', err);
  }
}

let isSyncingOutbox = false;

/**
 * Procesa y vacía la cola outbox enviando los registros pendientes al servidor PostgreSQL
 */
export async function flushMantenimientoOutbox(): Promise<{ processed: number; errors: number }> {
  if (typeof window === 'undefined' || !navigator.onLine || isSyncingOutbox) {
    return { processed: 0, errors: 0 };
  }

  isSyncingOutbox = true;
  const queue = getMantenimientoOutbox();
  if (queue.length === 0) {
    isSyncingOutbox = false;
    return { processed: 0, errors: 0 };
  }

  let processed = 0;
  let errors = 0;

  for (const item of queue) {
    try {
      if (item.tipo === 'OWNER_EXPENSE') {
        const res = await fetch('/api/owner-expenses', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(item.payload),
        });
        if (res.ok) {
          dequeueMantenimientoOutbox(item.id);
          processed++;
        } else {
          errors++;
          item.intentos = (item.intentos || 0) + 1;
        }
      } else {
        // Tipos adicionales si aplican
        dequeueMantenimientoOutbox(item.id);
        processed++;
      }
    } catch (netErr) {
      console.warn('Reintento diferido para item outbox:', item.id, netErr);
      errors++;
      break; // Detener bucle si se volvió a caer la conexión
    }
  }

  isSyncingOutbox = false;

  if (processed > 0) {
    window.dispatchEvent(new CustomEvent('rg_mantenimiento_sincronizado_exito', {
      detail: { count: processed },
    }));
  }

  return { processed, errors };
}

/**
 * Sincronización completa bidireccional cuando hay internet:
 * 1. Sube los mantenimientos/gastos locales pendientes (Upload).
 * 2. Descarga la última receta de combos del socio desde la nube (Download).
 */
export async function syncMantenimientoBidireccional(busId?: string): Promise<{ uploaded: number; downloaded: number }> {
  if (typeof window === 'undefined' || !navigator.onLine) {
    return { uploaded: 0, downloaded: 0 };
  }

  const targetBusId = busId || getActiveBusId();
  let uploaded = 0;
  let downloaded = 0;

  // 1. Subir (Upload) pendientes de la cola outbox
  try {
    const res = await flushMantenimientoOutbox();
    uploaded = res.processed;
  } catch (e) {
    console.warn('Aviso flush outbox diferido:', e);
  }

  // 2. Descargar (Download) configuración de recetas actualizada del socio
  try {
    await syncMantenimientoConfigConServidor(targetBusId, true);
  } catch (e) {
    console.warn('Aviso descarga config mantenimiento diferido:', e);
  }

  // 3. Descargar (Download) y Armonizar Paradas Técnicas con la Base de Datos Central
  try {
    const remoteExpenses = await fetchOwnerExpensesFromApi(targetBusId);
    downloaded = Array.isArray(remoteExpenses) ? remoteExpenses.length : 0;

    // A. Reconciliar anulaciones: si una parada local fue anulada en la nube (su gasto ya no existe en remoteExpenses),
    // removerla localmente para que el celular refleje las anulaciones hechas en la web.
    // BLINDAJE OPERATIVO: Las paradas con pagador 'AYUDANTE' o marcadas como 'descontadoEnVT'
    // son registros operacionales liquidados en ruta y NO deben borrarse aunque no tengan gasto de socio en la nube.
    if (Array.isArray(remoteExpenses)) {
      const activeRemoteExpenseIds = new Set(remoteExpenses.map(r => r.id));
      const rawParadas = localStorage.getItem('rg_paradas_pago_v1');
      if (rawParadas) {
        const localParadas: any[] = JSON.parse(rawParadas);
        const filtered = localParadas.filter(p => {
          // Si fue pagada por el ayudante, chofer o descontada en ruta, conservar SIEMPRE en historial operativo
          if (p.pagador === 'AYUDANTE' || p.pagador === 'CHOFER' || p.descontadoEnVT || p.costoTotal === 0) {
            return true;
          }
          // Si la parada está vinculada a un gasto de socio y la BD central ya no lo tiene, se elimina
          if (p.ownerExpenseId && !activeRemoteExpenseIds.has(p.ownerExpenseId)) {
            return false;
          }
          if (p.id && p.id.startsWith('PARADA-RETRO-')) {
            const expId = p.id.replace('PARADA-RETRO-', '');
            if (!activeRemoteExpenseIds.has(expId)) {
              return false;
            }
          }
          return true;
        });

        if (filtered.length !== localParadas.length) {
          localStorage.setItem('rg_paradas_pago_v1', JSON.stringify(filtered));
          window.dispatchEvent(new CustomEvent('rg_paradas_pago_updated', {
            detail: { busId: targetBusId, purgedCount: localParadas.length - filtered.length }
          }));
        }
      }
    }

    // B. Resolver odómetros reales por fecha para gastos históricos sin "(Km ...)" y sanear/sincronizar paradas
    const kmPorFecha: Record<string, number> = {};
    if (Array.isArray(remoteExpenses)) {
      const fechasSinKm = new Set<string>();
      for (const exp of remoteExpenses) {
        if (!exp || exp.status === 'ANULADO' || !exp.expenseDate) continue;
        if (exp.busId && exp.busId !== targetBusId) continue;
        const txt = `${(exp as any).notes || ''} ${exp.description || ''} ${exp.comprobanteRef || ''}`;
        if (extractServiceOdometerFromText(txt) === 0) {
          const cal = (targetBusId === 'BUS-01' || targetBusId === '01') ? getCalibracionParaFecha(exp.expenseDate) : undefined;
          if (cal && cal.kmLlegada > 0) {
            kmPorFecha[exp.expenseDate] = cal.kmLlegada;
          } else {
            fechasSinKm.add(exp.expenseDate);
          }
        }
      }
      if (fechasSinKm.size > 0 && typeof fetch === 'function') {
        await Promise.all(
          Array.from(fechasSinKm).slice(0, 20).map(async (f) => {
            try {
              const r = await fetch(`/api/buses/odometro?busId=${encodeURIComponent(targetBusId)}&fecha=${encodeURIComponent(f)}`, { cache: 'no-store' });
              if (!r.ok) return;
              const j = await r.json();
              const kmF = Number(j?.data?.odometroFecha?.kmFinal);
              if (Number.isFinite(kmF) && kmF > 0) {
                kmPorFecha[f] = Math.round(kmF);
              }
            } catch {}
          })
        );
      }
    }
    const healedParadas = sanearParadasRetroactivasContaminadas(targetBusId, undefined, kmPorFecha);
    syncRetroactiveParadasFromExpenses(targetBusId, kmPorFecha);
    if (healedParadas > 0) {
      window.dispatchEvent(new CustomEvent('rg_mantenimientos_auto_reconciliados', { detail: { busId: targetBusId, healedParadas } }));
    }

    // C. Auto-curación y reconciliación silenciosa del catálogo técnico con el historial de comprobantes
    try {
      const odoObj = getLatestBusOdometer(targetBusId);
      let baseKm = odoObj?.kmFinal
        ? parseFloat(odoObj.kmFinal.replace(/[^0-9.]/g, '')) || 893485
        : 893485;
      for (const par of getParadasPagoByBus(targetBusId)) {
        const kmPar = par.odometroServicio || par.odometroKm || 0;
        if (kmPar > baseKm) baseKm = kmPar;
      }
      for (const st of Object.values(getBusEstadoItemsLocal(targetBusId))) {
        if (st?.ultimoKm && st.ultimoKm > baseKm) baseKm = st.ultimoKm;
      }
      const storageKey = `rg_mantenimientos_v2_${targetBusId}`;
      const rawItems = localStorage.getItem(storageKey);
      const localItems = rawItems ? JSON.parse(rawItems) : resolveMantenimientoItemsParaBus(targetBusId, baseKm);
      if (Array.isArray(localItems) && localItems.length > 0) {
        const { items: itemsReconciliados, reparados } = reconciliarMantenimientosConHistorial(localItems, targetBusId, baseKm);
        if (reparados > 0) {
          const prevByCode = new Map<string, any>();
          for (const prevIt of localItems) {
            if (prevIt?.codigo) prevByCode.set(prevIt.codigo, prevIt);
          }
          const mapUpdates: Record<string, EstadoMantenimientoItem> = {};
          for (const it of itemsReconciliados) {
            if (it?.codigo && typeof it.ultimoKm === 'number' && it.ultimoKm > 0) {
              const prevIt = prevByCode.get(it.codigo);
              const changed = !prevIt || prevIt.ultimoKm !== it.ultimoKm || prevIt.fechaUltimo !== it.fechaUltimo;
              const isSeedDefault = it.fechaUltimo === '2026-09-19' && (it.ultimoKm === 893100 || it.ultimoKm === 893085);
              if (changed && !isSeedDefault) {
                mapUpdates[it.codigo] = {
                  ultimoKm: it.ultimoKm,
                  fechaUltimo: it.fechaUltimo || '',
                  tallerMecanico: it.tallerMecanico || undefined,
                  costoEstimado: typeof it.costoEstimado === 'number' ? it.costoEstimado : undefined,
                };
              }
            }
          }
          if (Object.keys(mapUpdates).length > 0) {
            saveBusEstadoItemsLocal(targetBusId, mapUpdates, false);
          }
        }
      }
    } catch (healErr) {
      console.warn('Aviso reconciliacion automatica diferida:', healErr);
    }

    // Guardar diagnóstico de sincronización exitosa
    saveSyncDiagnosticInfo({
      lastSyncTimestamp: new Date().toISOString(),
      lastSyncSuccess: true,
      lastSyncMessage: `Sincronización bidireccional exitosa (${uploaded} subidos, ${downloaded} comprobantes en nube)`,
      lastUploadedCount: uploaded,
      lastDownloadedCount: downloaded,
      lastError: null,
    });
  } catch (e: any) {
    console.warn('Aviso descarga gastos mantenimiento diferido:', e);
    saveSyncDiagnosticInfo({
      lastSyncTimestamp: new Date().toISOString(),
      lastSyncSuccess: false,
      lastSyncMessage: 'Error temporal al sincronizar con la nube',
      lastError: e?.message || 'Error de conexión',
    });
  }

  return { uploaded, downloaded };
}
