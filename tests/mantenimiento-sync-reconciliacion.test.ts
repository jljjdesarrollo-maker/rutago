import { describe, it, expect, beforeEach } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

// Mock de localStorage, window y navigator para entorno de testing en Bun
const storageMap: Record<string, string> = {};
const dispatchedEvents: string[] = [];
const mockLocalStorage = {
  getItem: (k: string) => storageMap[k] ?? null,
  setItem: (k: string, v: string) => { storageMap[k] = String(v); },
  removeItem: (k: string) => { delete storageMap[k]; },
  clear: () => { Object.keys(storageMap).forEach(k => delete storageMap[k]); },
  length: 0,
  key: () => null,
};

(globalThis as any).window = {
  dispatchEvent: (ev: any) => {
    if (ev?.type) dispatchedEvents.push(ev.type);
  },
  addEventListener: () => {},
  removeEventListener: () => {},
};
(globalThis as any).localStorage = mockLocalStorage;
(globalThis as any).navigator = { onLine: true };

import {
  extractMaintenanceCodesFromText,
  extractServiceOdometerFromText,
  mergeEstadoItemsMap,
  saveBusEstadoItemsLocal,
  getBusEstadoItemsLocal,
  reconciliarMantenimientosConHistorial,
  resolveMantenimientoItemsParaBus,
  type EstadoMantenimientoItem,
} from '@/lib/mantenimiento-estaciones';
import {
  saveParadaPago,
  getParadasPagoByBus,
  syncRetroactiveParadasFromExpenses,
  calcularDurabilidadRepuesto,
} from '@/lib/paradas-vt-storage';
import { syncMantenimientoBidireccional } from '@/lib/mantenimiento-sync';
import { isDirectOwnerExpense } from '@/lib/monthly-audit-statement';

describe('🔄 SINCRONIZACIÓN MULTI-DISPOSITIVO, RECONCILIACIÓN Y PRECISIÓN (v3.61.90)', () => {
  beforeEach(() => {
    mockLocalStorage.clear();
    dispatchedEvents.length = 0;
  });

  it('1. Reconstruye Lubricadora + 3 Filtros desde OwnerExpense de PostgreSQL y reconcilia todos los contadores', () => {
    const busId = 'BUS-01';
    const descLub =
      'Servicio Rápido Lubricadora [Aceite de Motor (Fluido), Filtro de Aceite de Motor, Filtro Trampa de Agua (Separador Diésel), Filtro de Combustible Secundario] [MNT-ACEITE-MOT, MNT-FILT-ACEITE, MNT-FILT-TRAMPA, MNT-FILT-DIESEL-SEC] (Km 915.975)';

    mockLocalStorage.setItem(
      'rutago_owner_expenses_v1',
      JSON.stringify([
        {
          id: 'gasto-lub-2026-11-30',
          busId,
          expenseDate: '2026-11-30',
          category: 'ACEITES_FILTROS',
          description: descLub,
          provider: 'Lubricadora esmeralda',
          totalAmount: 143.25,
          paidAmount: 0,
          pendingBalance: 143.25,
          paymentMethod: 'CREDITO_PENDIENTE',
          status: 'PENDIENTE',
          createdAt: '2026-11-30T18:00:00.000Z',
        },
      ])
    );

    const codes = extractMaintenanceCodesFromText(descLub);
    expect(codes).toContain('MNT-ACEITE-MOT');
    expect(codes).toContain('MNT-FILT-ACEITE');
    expect(codes).toContain('MNT-FILT-TRAMPA');
    expect(codes).toContain('MNT-FILT-DIESEL-SEC');
    expect(extractServiceOdometerFromText(descLub)).toBe(915975);

    const creadas = syncRetroactiveParadasFromExpenses(busId);
    expect(creadas).toBe(1);

    const paradas = getParadasPagoByBus(busId);
    expect(paradas.length).toBe(1);
    expect(paradas[0].odometroServicio).toBe(915975);
    expect(paradas[0].codigosMantenimiento).toEqual(
      expect.arrayContaining([
        'MNT-ACEITE-MOT',
        'MNT-FILT-ACEITE',
        'MNT-FILT-TRAMPA',
        'MNT-FILT-DIESEL-SEC',
      ])
    );

    const initialItems = resolveMantenimientoItemsParaBus(busId, 918608);
    const { items: reconciliados, reparados } = reconciliarMantenimientosConHistorial(
      initialItems,
      busId,
      918608
    );

    expect(reparados).toBeGreaterThanOrEqual(4);
    for (const cod of [
      'MNT-ACEITE-MOT',
      'MNT-FILT-ACEITE',
      'MNT-FILT-TRAMPA',
      'MNT-FILT-DIESEL-SEC',
    ]) {
      const it = reconciliados.find((x) => x.codigo === cod);
      expect(it).toBeDefined();
      expect(it?.ultimoKm).toBe(915975);
      expect(it?.fechaUltimo).toBe('2026-11-30');
    }
  });

  it('2. Reconcilia descripciones legadas sin corchetes [MNT-...] preservando aislamiento IZQ/DER en frenos y bocinas', () => {
    const busId = 'BUS-01';
    mockLocalStorage.setItem(
      'rutago_owner_expenses_v1',
      JSON.stringify([
        {
          id: 'exp-frenos-dic01',
          busId,
          expenseDate: '2026-12-01',
          category: 'FRENOS_RODAJE',
          description:
            'Frenos, Rodaje y Suspensión: Zapatas y tambores delanteros lado izquierdo, Zapatas y tambores delanteros lado derecho, Engrase Bocinas Delanteras (Km 916.315)',
          provider: 'Taller de Frenos victor pecas',
          totalAmount: 55,
          paidAmount: 0,
          pendingBalance: 55,
          paymentMethod: 'CREDITO_PENDIENTE',
          status: 'PENDIENTE',
          createdAt: '2026-12-01T18:03:00.000Z',
        },
      ])
    );

    syncRetroactiveParadasFromExpenses(busId);
    const initialItems = resolveMantenimientoItemsParaBus(busId, 918608);
    const { items: reconciliados } = reconciliarMantenimientosConHistorial(
      initialItems,
      busId,
      918608
    );

    const delIzq = reconciliados.find((i) => i.codigo === 'MNT-ZAPATAS-DEL-IZQ');
    const delDer = reconciliados.find((i) => i.codigo === 'MNT-ZAPATAS-DEL-DER');
    const postIzq = reconciliados.find((i) => i.codigo === 'MNT-ZAPATAS-POST-IZQ');
    const bocDel = reconciliados.find((i) => i.codigo === 'MNT-BOCINAS-DEL');

    expect(delIzq?.ultimoKm).toBe(916315);
    expect(delIzq?.fechaUltimo).toBe('2026-12-01');
    expect(delDer?.ultimoKm).toBe(916315);
    expect(bocDel?.ultimoKm).toBe(916315);
    expect(postIzq?.ultimoKm).not.toBe(916315);
  });

  it('3. Fusión monotónica de estadoItems protege calibraciones $0 del chofer entre PC y celular', () => {
    const busId = 'BUS-01';
    const localMap: Record<string, EstadoMantenimientoItem> = {
      'MNT-ENGRASE-CHASIS': {
        ultimoKm: 917200,
        fechaUltimo: '2026-12-02',
        tallerMecanico: 'Chofer (Mano de obra propia)',
        costoEstimado: 0,
      },
    };
    const staleCloudMap: Record<string, EstadoMantenimientoItem> = {
      'MNT-ENGRASE-CHASIS': {
        ultimoKm: 893085,
        fechaUltimo: '2026-09-19',
        tallerMecanico: 'Fábrica',
      },
      'MNT-FILT-ACEITE': {
        ultimoKm: 915975,
        fechaUltimo: '2026-11-30',
        tallerMecanico: 'Lubricadora esmeralda',
        costoEstimado: 35.81,
      },
    };

    const { merged } = mergeEstadoItemsMap(localMap, staleCloudMap, false);
    expect(merged['MNT-ENGRASE-CHASIS'].ultimoKm).toBe(917200);
    expect(merged['MNT-ENGRASE-CHASIS'].fechaUltimo).toBe('2026-12-02');
    expect(merged['MNT-FILT-ACEITE'].ultimoKm).toBe(915975);

    const { merged: forced } = mergeEstadoItemsMap(localMap, staleCloudMap, true);
    expect(forced['MNT-ENGRASE-CHASIS'].ultimoKm).toBe(893085);

    saveBusEstadoItemsLocal(busId, merged, true);
    expect(getBusEstadoItemsLocal(busId)['MNT-ENGRASE-CHASIS'].ultimoKm).toBe(917200);
    const resolved = resolveMantenimientoItemsParaBus(busId, 918608);
    expect(resolved.find((i) => i.codigo === 'MNT-ENGRASE-CHASIS')?.ultimoKm).toBe(917200);
    expect(resolved.find((i) => i.codigo === 'MNT-FILT-ACEITE')?.ultimoKm).toBe(915975);
  });

  it('4. syncMantenimientoBidireccional hidrata estadoItems y auto-reconcilia en móvil limpio sin widget previo', async () => {
    const busId = 'BUS-01';
    const originalFetch = globalThis.fetch;
    try {
      (globalThis as any).fetch = async (url: string) => {
        if (String(url).includes('/api/config/mantenimiento')) {
          return new Response(
            JSON.stringify({
              success: true,
              data: {
                moduloActivo: true,
                nivelControl: 'TOTAL',
                estadoItems: {
                  'MNT-ENGRASE-CHASIS': {
                    ultimoKm: 917500,
                    fechaUltimo: '2026-12-03',
                    tallerMecanico: 'Chofer (Mano de obra propia)',
                    costoEstimado: 0,
                  },
                },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (String(url).includes('/api/owner-expenses')) {
          return new Response(
            JSON.stringify({
              success: true,
              data: [
                {
                  id: 'exp-lub-cloud-01',
                  busId,
                  expenseDate: '2026-11-30',
                  category: 'ACEITES_FILTROS',
                  description:
                    '[HISTÓRICO RUTA LIQUIDADO 2026-11-30] Servicio Rápido Lubricadora [Aceite de Motor (Fluido), Filtro de Aceite de Motor, Filtro Trampa de Agua (Separador Diésel), Filtro de Combustible Secundario] [MNT-ACEITE-MOT, MNT-FILT-ACEITE, MNT-FILT-TRAMPA, MNT-FILT-DIESEL-SEC] (Km 915.975)',
                  provider: 'Lubricadora esmeralda',
                  totalAmount: 143.25,
                  paidAmount: 143.25,
                  pendingBalance: 0,
                  paymentMethod: 'EFECTIVO',
                  status: 'PAGADO',
                  origenPago: 'AYUDANTE_RUTA',
                  descontadoEnRuta: true,
                  createdAt: '2026-11-30T19:00:00.000Z',
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      };

      expect(mockLocalStorage.getItem(`rg_mantenimientos_v2_${busId}`)).toBeNull();

      await syncMantenimientoBidireccional(busId);

      const estado = getBusEstadoItemsLocal(busId);
      expect(estado['MNT-ENGRASE-CHASIS']?.ultimoKm).toBe(917500);
      expect(estado['MNT-ACEITE-MOT']?.ultimoKm).toBe(915975);
      expect(estado['MNT-FILT-ACEITE']?.ultimoKm).toBe(915975);
      expect(estado['MNT-FILT-TRAMPA']?.ultimoKm).toBe(915975);
      expect(estado['MNT-FILT-DIESEL-SEC']?.ultimoKm).toBe(915975);
    } finally {
      (globalThis as any).fetch = originalFetch;
    }
  });

  it('5. calcularDurabilidadRepuesto evita falso positivo entre llanta usada posterior y zapatas/tambores posteriores', () => {
    const busId = 'BUS-01';
    saveParadaPago({
      id: 'PARADA-FRENOS-POST-DER',
      busId,
      disco: '01',
      fecha: '2026-11-22',
      estacionId: 'FRENOS_RUEDAS',
      estacionNombre: 'Frenos, Rodaje y Suspensión',
      taller: 'Taller de Frenos',
      detalleTrabajo: 'Frenos, Rodaje y Suspensión: Zapatas y tambores posteriores lado derecho',
      odometroKm: 914075,
      odometroServicio: 914075,
      costoTotal: 180,
      pagador: 'SOCIO',
      createdAt: '2026-11-22T15:00:00.000Z',
    });

    const durLlanta = calcularDurabilidadRepuesto(
      busId,
      'compra de llanta usada para la parte posterior',
      914326,
      '2026-11-25'
    );

    expect(durLlanta.duracionKm).toBeUndefined();
    expect(durLlanta.alertaGarantia).toBeUndefined();

    saveParadaPago({
      id: 'PARADA-LLANTA-PREVIA',
      busId,
      disco: '01',
      fecha: '2026-10-01',
      estacionId: 'ALINEACION',
      estacionNombre: 'Arreglo / Novedad Extraordinaria',
      taller: 'Tecnicentro',
      detalleTrabajo: 'Cambio de llanta nueva posterior derecha',
      odometroKm: 895000,
      odometroServicio: 895000,
      costoTotal: 290,
      pagador: 'SOCIO',
      createdAt: '2026-10-01T10:00:00.000Z',
    });

    const durLlantaReal = calcularDurabilidadRepuesto(
      busId,
      'compra de llanta usada posterior',
      914326,
      '2026-11-25'
    );
    expect(durLlantaReal.duracionKm).toBe(19326);
    expect(durLlantaReal.ultimoServicio?.id).toBe('PARADA-LLANTA-PREVIA');
  });

  it('6. Respaldo histórico [HISTÓRICO RUTA LIQUIDADO] de Lubricadora NO duplica descuento al socio', () => {
    const respaldoHistorico = {
      id: 'gasto-lub-hist-01',
      busId: 'BUS-01',
      expenseDate: '2026-11-30',
      category: 'ACEITES_FILTROS',
      description:
        '[HISTÓRICO RUTA LIQUIDADO 2026-11-30] Servicio Rápido Lubricadora [Aceite de Motor (Fluido)] [MNT-ACEITE-MOT] (Km 915.975)',
      provider: 'Lubricadora esmeralda',
      totalAmount: 143.25,
      paidAmount: 143.25,
      pendingBalance: 0,
      paymentMethod: 'EFECTIVO',
      status: 'PAGADO',
      origenPago: 'AYUDANTE_RUTA',
      descontadoEnRuta: true,
    };

    expect(isDirectOwnerExpense(respaldoHistorico)).toBe(false);
  });

  it('7. Verificación estática de ChoferMantenimientoWidget y MantenimientoEstacionesModal (categoría, método pago y pushEstadoItems)', () => {
    const widgetSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/transport/ChoferMantenimientoWidget.tsx'),
      'utf8'
    );
    const modalSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/transport/mantenimiento/MantenimientoEstacionesModal.tsx'),
      'utf8'
    );

    expect(widgetSrc).toContain("categoriaArreglo = 'LLANTAS'");
    expect(widgetSrc).toContain("const apiMethod = esFechaAnteriorAyudante ? 'EFECTIVO' : paymentMethod;");
    expect(widgetSrc).not.toContain("const apiMethod = esFechaAnteriorAyudante ? 'EFECTIVO' : 'EFECTIVO';");

    expect(widgetSrc).toContain('[HISTÓRICO RUTA LIQUIDADO ${fechaEfectiva}]');
    expect(widgetSrc).toContain('pushEstadoItemsAlServidor(activeBusId, estadoUpdatesLub)');
    expect(widgetSrc).toContain('pushEstadoItemsAlServidor(activeBusId, estadoUpdatesEstacion)');

    expect(modalSrc).toContain('pushEstadoItemsAlServidor(activeBusId, estadoUpdates)');
    expect(modalSrc).toContain("[${estacionCodigosSeleccionados.join(', ')}] (Km ${kmServicio.toLocaleString()})");
  });
});
