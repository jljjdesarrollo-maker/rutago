import { describe, it, expect, beforeEach } from 'bun:test';

const storageMap: Record<string, string> = {};
const mockLocalStorage = {
  getItem: (k: string) => storageMap[k] ?? null,
  setItem: (k: string, v: string) => {
    storageMap[k] = String(v);
  },
  removeItem: (k: string) => {
    delete storageMap[k];
  },
  clear: () => {
    Object.keys(storageMap).forEach((k) => delete storageMap[k]);
  },
  length: 0,
  key: () => null,
};
(globalThis as any).window = {
  dispatchEvent: () => {},
  addEventListener: () => {},
  removeEventListener: () => {},
};
(globalThis as any).localStorage = mockLocalStorage;

import {
  syncRetroactiveParadasFromExpenses,
  getParadasPagoByBus,
  type ParadaPagoRegistro,
} from '@/lib/paradas-vt-storage';
import {
  calcularComparativasHistoricas,
  calcularResumenPeriodoHistorial,
  construirHojasDeVidaPorComponente,
  filtrarParadasPorRangoFechas,
  formatTrabajoLegible,
  isPagadorChoferReal,
  resolverRangoPreset,
  validarRangoMaximo6Meses,
} from '@/lib/mantenimiento-historial-analytics';
import { buildMantenimientoPdfModel } from '@/lib/generate-mantenimiento-historial-pdf';

describe('📘 COMPRENSIÓN OPERATIVA DE MANTENIMIENTOS Y PDF (v3.61.92)', () => {
  beforeEach(() => {
    mockLocalStorage.clear();
  });

  it('1. formatTrabajoLegible limpia plantillas contables y códigos técnicos [MNT-...] sin ocultar lo hecho', () => {
    const parada: ParadaPagoRegistro = {
      id: 'P-LEG-1',
      busId: 'BUS-01',
      disco: '01',
      fecha: '2026-11-10',
      estacionId: 'LUBRICADORA',
      estacionNombre: 'Lubricadora (Combo)',
      taller: 'Lubricadora El Valle',
      odometroKm: 908500,
      odometroServicio: 908500,
      costoTotal: 145,
      pagador: 'SOCIO',
      detalleTrabajo:
        '[HISTÓRICO RUTA LIQUIDADO 2026-11-10] Novedad / Arreglo: Cambio de aceite de corona y motor [MNT-ACEITE-CORONA, MNT-ACEITE-MOT] (Km 908,500) - Lubricadora El Valle',
      codigosMantenimiento: ['MNT-ACEITE-CORONA', 'MNT-ACEITE-MOT'],
      createdAt: '2026-11-10T10:00:00Z',
    };

    const legible = formatTrabajoLegible(parada);
    expect(legible.tituloTrabajo).not.toContain('HISTÓRICO RUTA LIQUIDADO');
    expect(legible.tituloTrabajo).not.toContain('MNT-ACEITE-CORONA');
    expect(legible.tituloTrabajo).not.toContain('Km 908,500');
    expect(legible.tituloTrabajo.toLowerCase()).toContain('corona');
    expect(legible.codigosResueltos).toContain('MNT-ACEITE-CORONA');
    expect(legible.codigosResueltos).toContain('MNT-ACEITE-MOT');
    expect(legible.chipsItems.length).toBeGreaterThanOrEqual(2);
  });

  it('2. calcularComparativasHistoricas busca cambios previos fuera del período filtrado y detecta desgaste prematuro (<60%)', () => {
    // Cambio previo hace ~3 meses a 895,000 km (Aceite de Corona intervalo estándar 30,000 km)
    const cambioAnterior: ParadaPagoRegistro = {
      id: 'P-CORONA-OLD',
      busId: 'BUS-01',
      disco: '01',
      fecha: '2026-08-10',
      estacionId: 'LUBRICADORA',
      estacionNombre: 'Lubricadora (Combo)',
      taller: 'Lubricadora Norte',
      odometroKm: 895000,
      odometroServicio: 895000,
      costoTotal: 90,
      pagador: 'SOCIO',
      detalleTrabajo: 'Cambio de aceite de corona',
      codigosMantenimiento: ['MNT-ACEITE-CORONA'],
      createdAt: '2026-08-10T10:00:00Z',
    };

    // Nuevo cambio en noviembre solo 12,000 km después (40% de 30,000 km -> alerta prematura)
    const cambioReciente: ParadaPagoRegistro = {
      id: 'P-CORONA-NEW',
      busId: 'BUS-01',
      disco: '01',
      fecha: '2026-11-15',
      estacionId: 'LUBRICADORA',
      estacionNombre: 'Lubricadora (Combo)',
      taller: 'Lubricadora Sur',
      odometroKm: 907000,
      odometroServicio: 907000,
      costoTotal: 95,
      pagador: 'SOCIO',
      detalleTrabajo: 'Cambio de aceite de corona',
      codigosMantenimiento: ['MNT-ACEITE-CORONA'],
      createdAt: '2026-11-15T10:00:00Z',
    };

    const comparativas = calcularComparativasHistoricas([cambioAnterior, cambioReciente]);
    const compReciente = comparativas.get('P-CORONA-NEW');
    expect(compReciente).toBeDefined();
    expect(compReciente?.kmDesdeAnterior).toBe(12000);
    expect(compReciente?.diasDesdeAnterior).toBe(97);
    expect(compReciente?.alertaPrematura).toBe(true);
    expect(compReciente?.tallerAnterior).toBe('Lubricadora Norte');
  });

  it('3. Diferencia compra de llantas vs parchadas menores y separa zapatas en 4 ruedas independientes', () => {
    const paradas: ParadaPagoRegistro[] = [
      {
        id: 'P-LL-COMPRA',
        busId: 'BUS-01',
        disco: '01',
        fecha: '2026-11-01',
        estacionId: 'LLANTAS',
        estacionNombre: 'Alineación y Llantas',
        taller: 'Llantas Sur',
        odometroKm: 905000,
        costoTotal: 640,
        pagador: 'SOCIO',
        detalleTrabajo: 'Compra e instalación 2 llantas nuevas posteriores [LLANTAS:2|NUEVA|POSTERIOR]',
        codigosMantenimiento: ['MNT-ALINEACION-LLANTAS'],
        createdAt: '2026-11-01T10:00:00Z',
      },
      {
        id: 'P-LL-PARCHE',
        busId: 'BUS-01',
        disco: '01',
        fecha: '2026-11-05',
        estacionId: 'ARREGLO_EXTRAORDINARIO',
        estacionNombre: 'Arreglo en Ruta',
        taller: 'Vulcanizadora Catamayo',
        odometroKm: 906200,
        costoTotal: 8,
        pagador: 'AYUDANTE',
        detalleTrabajo: 'Parchada de llanta posterior derecha por clavo',
        codigosMantenimiento: [],
        createdAt: '2026-11-05T14:00:00Z',
      },
      {
        id: 'P-ZAP-4',
        busId: 'BUS-01',
        disco: '01',
        fecha: '2026-11-08',
        estacionId: 'FRENOS_RUEDAS',
        estacionNombre: 'Frenos y Rodaje',
        taller: 'Frenos Loja',
        odometroKm: 907100,
        costoTotal: 180,
        pagador: 'SOCIO',
        detalleTrabajo: 'Cambio de zapatas delanteras izquierda y posterior derecha',
        codigosMantenimiento: ['MNT-ZAPATAS-DEL-IZQ', 'MNT-ZAPATAS-POST-DER'],
        createdAt: '2026-11-08T09:00:00Z',
      },
    ];

    const comp = calcularComparativasHistoricas(paradas);
    const resumen = calcularResumenPeriodoHistorial(paradas, comp);
    expect(resumen.llantasCompradasTotal).toBe(2);
    expect(resumen.llantasNuevas).toBe(2);
    expect(resumen.llantasServiciosMenores).toBe(1);
    expect(resumen.zapatasCambios.delIzq).toBe(1);
    expect(resumen.zapatasCambios.delDer).toBe(0);
    expect(resumen.zapatasCambios.postIzq).toBe(0);
    expect(resumen.zapatasCambios.postDer).toBe(1);
    expect(resumen.zapatasCambios.total).toBe(2);
  });

  it('4. Prorratea facturas conjuntas entre componentes en Hoja de Vida sin doble conteo de dinero', () => {
    const facturaConjunta: ParadaPagoRegistro = {
      id: 'P-COMBO-1',
      busId: 'BUS-01',
      disco: '01',
      fecha: '2026-11-12',
      estacionId: 'LUBRICADORA',
      estacionNombre: 'Lubricadora (Combo)',
      taller: 'Lubricadora Central',
      odometroKm: 908000,
      costoTotal: 120,
      pagador: 'SOCIO',
      detalleTrabajo: 'Cambio aceite de motor y aceite de corona',
      codigosMantenimiento: ['MNT-ACEITE-MOT', 'MNT-ACEITE-CORONA'],
      createdAt: '2026-11-12T10:00:00Z',
    };

    const comp = calcularComparativasHistoricas([facturaConjunta]);
    const hojas = construirHojasDeVidaPorComponente([facturaConjunta], comp);
    const hojaMotor = hojas.find((h) => h.codigo === 'MNT-ACEITE-MOT');
    const hojaCorona = hojas.find((h) => h.codigo === 'MNT-ACEITE-CORONA');

    expect(hojaMotor).toBeDefined();
    expect(hojaCorona).toBeDefined();
    expect(hojaMotor?.costoTotalProrrateado).toBe(60);
    expect(hojaCorona?.costoTotalProrrateado).toBe(60);
    expect(hojaMotor?.eventos[0].esFacturaCompartida).toBe(true);
  });

  it('5. Valida presets 1M/3M/6M y rechaza rangos personalizados superiores a 6 meses (>185 días)', () => {
    const r1m = resolverRangoPreset('1M', new Date('2026-11-20T12:00:00'));
    expect(validarRangoMaximo6Meses(r1m.desde, r1m.hasta).valido).toBe(true);

    const r6m = resolverRangoPreset('6M', new Date('2026-11-20T12:00:00'));
    expect(validarRangoMaximo6Meses(r6m.desde, r6m.hasta).valido).toBe(true);

    const exceso = validarRangoMaximo6Meses('2026-01-01', '2026-09-01');
    expect(exceso.valido).toBe(false);
    expect(exceso.mensajeError).toContain('6 meses');

    const invertido = validarRangoMaximo6Meses('2026-11-10', '2026-10-01');
    expect(invertido.valido).toBe(false);
  });

  it('6. Excluye DailyRecord.expenses (arqueo ayudante) y evita clasificar garantías $0 como pagador CHOFER', () => {
    // Sembrar registros en DailyRecord que NO deben entrar al historial de mantenimiento
    mockLocalStorage.setItem(
      'rutago_daily_records_BUS-01',
      JSON.stringify([
        {
          id: 'DR-1',
          date: '2026-11-14',
          expenses: [{ id: 'EX-ARQ-1', description: 'Foco en arqueo', amount: 5 }],
        },
      ])
    );

    mockLocalStorage.setItem(
      'rutago_owner_expenses_v1',
      JSON.stringify([
        {
          id: 'gasto-arreglo-garantia-1',
          busId: 'BUS-01',
          expenseDate: '2026-11-14',
          category: 'FRENOS_RODAJE',
          description: 'Revisión / Garantía: Ajuste de rache posterior (Km 908,900) - Frenos Loja [Garantía / Sin costo]',
          provider: 'Frenos Loja',
          totalAmount: 0,
          paidAmount: 0,
          pendingBalance: 0,
          paymentMethod: 'EFECTIVO',
          status: 'PAGADO',
          origenPago: 'SOCIO_DIRECTO',
          createdAt: '2026-11-14T11:00:00Z',
        },
      ])
    );

    syncRetroactiveParadasFromExpenses('BUS-01');
    const paradas = getParadasPagoByBus('BUS-01');
    expect(paradas.length).toBe(1);
    expect(paradas[0].pagador).toBe('SOCIO');
    expect(isPagadorChoferReal(paradas[0])).toBe(false);
  });

  it('7. buildMantenimientoPdfModel arma la página ejecutiva 1 y la bitácora cronológica 2+ sin dependencias de DOM', () => {
    const paradas: ParadaPagoRegistro[] = [
      {
        id: 'P-PDF-1',
        busId: 'BUS-01',
        disco: '01',
        fecha: '2026-10-05',
        estacionId: 'LUBRICADORA',
        estacionNombre: 'Lubricadora (Combo)',
        taller: 'Lubricadora Loja',
        odometroKm: 901000,
        costoTotal: 110,
        pagador: 'SOCIO',
        detalleTrabajo: 'Cambio aceite de motor',
        codigosMantenimiento: ['MNT-ACEITE-MOT'],
        createdAt: '2026-10-05T10:00:00Z',
      },
      {
        id: 'P-PDF-2',
        busId: 'BUS-01',
        disco: '01',
        fecha: '2026-11-10',
        estacionId: 'LLANTAS',
        estacionNombre: 'Alineación y Llantas',
        taller: 'Importadora Sur',
        odometroKm: 907500,
        costoTotal: 680,
        pagador: 'SOCIO',
        detalleTrabajo: '2 llantas nuevas delanteras [LLANTAS:2|NUEVA|DELANTERO]',
        codigosMantenimiento: ['MNT-ALINEACION-LLANTAS'],
        createdAt: '2026-11-10T10:00:00Z',
      },
    ];

    const filtradas = filtrarParadasPorRangoFechas(paradas, '2026-10-01', '2026-11-30');
    const model = buildMantenimientoPdfModel({
      busDisco: '01',
      busPlaca: 'TAA-5152',
      desde: '2026-10-01',
      hasta: '2026-11-30',
      presetLabel: 'Últimos 3 Meses (3M)',
      modo: 'COMPLETO',
      paradasPeriodo: filtradas,
      paradasCompletaBus: paradas,
    });

    expect(model.resumen.totalServicios).toBe(2);
    expect(model.resumen.llantasCompradasTotal).toBe(2);
    expect(model.cronologia.length).toBe(2);
    expect(model.componentesResumen.length).toBeGreaterThanOrEqual(2);
    expect(model.busLabel).toContain('01');
  });
});
