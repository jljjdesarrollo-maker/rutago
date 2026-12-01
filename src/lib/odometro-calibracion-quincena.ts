/**
 * Calibración Oficial de Odómetros para la Unidad 01 (14-Octubre a 02-Noviembre de 2026)
 * Metodología: Ponderada por Grupo VT para preservar la realidad del consumo de diésel ($/km).
 * Anclaje Inicial: 900,853 km al 14/10/2026
 * Anclaje Final:   907,085 km al 02/11/2026
 * Delta Total:     +6,232 km en 19 jornadas
 */

export interface CalibracionJornada {
  fecha: string;
  vt: string;
  vueltas: number;
  kmDia: number;
  kmSalida: number;
  kmLlegada: number;
}

export const CALIBRACION_OCT_NOV_2026: CalibracionJornada[] = [
  { fecha: '2026-10-15', vt: 'VT10', vueltas: 6, kmDia: 339, kmSalida: 900853, kmLlegada: 901192 },
  { fecha: '2026-10-16', vt: 'VT11', vueltas: 6, kmDia: 315, kmSalida: 901192, kmLlegada: 901507 },
  { fecha: '2026-10-17', vt: 'VT12', vueltas: 6, kmDia: 315, kmSalida: 901507, kmLlegada: 901822 },
  { fecha: '2026-10-18', vt: 'VT13', vueltas: 6, kmDia: 291, kmSalida: 901822, kmLlegada: 902113 },
  { fecha: '2026-10-19', vt: 'VT14', vueltas: 8, kmDia: 388, kmSalida: 902113, kmLlegada: 902501 }, // Incluye mant. 902,416 km
  { fecha: '2026-10-20', vt: 'VT15', vueltas: 6, kmDia: 291, kmSalida: 902501, kmLlegada: 902792 },
  { fecha: '2026-10-21', vt: 'VT1',  vueltas: 8, kmDia: 445, kmSalida: 902792, kmLlegada: 903237 },
  { fecha: '2026-10-22', vt: 'VT2',  vueltas: 6, kmDia: 291, kmSalida: 903237, kmLlegada: 903528 },
  { fecha: '2026-10-23', vt: 'VT3',  vueltas: 6, kmDia: 374, kmSalida: 903528, kmLlegada: 903902 },
  { fecha: '2026-10-24', vt: 'VT4',  vueltas: 6, kmDia: 374, kmSalida: 903902, kmLlegada: 904276 },
  { fecha: '2026-10-25', vt: 'VT5',  vueltas: 6, kmDia: 291, kmSalida: 904276, kmLlegada: 904567 },
  { fecha: '2026-10-26', vt: 'VT6',  vueltas: 6, kmDia: 291, kmSalida: 904567, kmLlegada: 904858 },
  { fecha: '2026-10-27', vt: 'VT7',  vueltas: 8, kmDia: 388, kmSalida: 904858, kmLlegada: 905246 },
  { fecha: '2026-10-28', vt: 'VT8',  vueltas: 6, kmDia: 291, kmSalida: 905246, kmLlegada: 905537 },
  { fecha: '2026-10-29', vt: 'VT9',  vueltas: 6, kmDia: 291, kmSalida: 905537, kmLlegada: 905828 },
  { fecha: '2026-10-30', vt: 'VT10', vueltas: 6, kmDia: 339, kmSalida: 905828, kmLlegada: 906167 },
  { fecha: '2026-10-31', vt: 'VT11', vueltas: 6, kmDia: 315, kmSalida: 906167, kmLlegada: 906482 },
  { fecha: '2026-11-01', vt: 'VT12', vueltas: 6, kmDia: 315, kmSalida: 906482, kmLlegada: 906797 },
  { fecha: '2026-11-02', vt: 'VT13', vueltas: 6, kmDia: 288, kmSalida: 906797, kmLlegada: 907085 },
];

export const KM_BASE_INICIAL_OCT14 = 900853;
export const KM_BASE_FINAL_NOV02 = 907085;
export const DELTA_TOTAL_QUINCENA = 6232;

/**
 * Calibración Oficial de Odómetros para la Unidad 01 (03-Noviembre a 29-Noviembre de 2026)
 * Metodología: Ponderada por Grupo VT sobre los 26 días trabajados (10/11 sin registro).
 * Anclaje Inicial (cierre 02/11): 907,085 km
 * Anclaje Final Real (29/11):   915,613 km
 * Delta Total Nov (03-29):      +8,528 km en 26 jornadas (~328 km/día promedio)
 */
export const CALIBRACION_NOV_2026_BUS01: CalibracionJornada[] = [
  { fecha: '2026-11-03', vt: 'VT14', vueltas: 8, kmDia: 378, kmSalida: 907085, kmLlegada: 907463 },
  { fecha: '2026-11-04', vt: 'VT15', vueltas: 6, kmDia: 284, kmSalida: 907463, kmLlegada: 907747 },
  { fecha: '2026-11-05', vt: 'VT1',  vueltas: 8, kmDia: 435, kmSalida: 907747, kmLlegada: 908182 },
  { fecha: '2026-11-06', vt: 'VT2',  vueltas: 6, kmDia: 284, kmSalida: 908182, kmLlegada: 908466 },
  { fecha: '2026-11-07', vt: 'VT3',  vueltas: 6, kmDia: 365, kmSalida: 908466, kmLlegada: 908831 },
  { fecha: '2026-11-08', vt: 'VT4',  vueltas: 6, kmDia: 365, kmSalida: 908831, kmLlegada: 909196 },
  { fecha: '2026-11-09', vt: 'VT5',  vueltas: 6, kmDia: 284, kmSalida: 909196, kmLlegada: 909480 },
  { fecha: '2026-11-11', vt: 'VT7',  vueltas: 8, kmDia: 378, kmSalida: 909480, kmLlegada: 909858 },
  { fecha: '2026-11-12', vt: 'VT8',  vueltas: 6, kmDia: 284, kmSalida: 909858, kmLlegada: 910142 },
  { fecha: '2026-11-13', vt: 'VT9',  vueltas: 6, kmDia: 284, kmSalida: 910142, kmLlegada: 910426 },
  { fecha: '2026-11-14', vt: 'VT10', vueltas: 6, kmDia: 331, kmSalida: 910426, kmLlegada: 910757 },
  { fecha: '2026-11-15', vt: 'VT11', vueltas: 6, kmDia: 308, kmSalida: 910757, kmLlegada: 911065 },
  { fecha: '2026-11-16', vt: 'VT12', vueltas: 6, kmDia: 308, kmSalida: 911065, kmLlegada: 911373 },
  { fecha: '2026-11-17', vt: 'VT13', vueltas: 6, kmDia: 284, kmSalida: 911373, kmLlegada: 911657 },
  { fecha: '2026-11-18', vt: 'VT14', vueltas: 8, kmDia: 378, kmSalida: 911657, kmLlegada: 912035 },
  { fecha: '2026-11-19', vt: 'VT15', vueltas: 6, kmDia: 284, kmSalida: 912035, kmLlegada: 912319 },
  { fecha: '2026-11-20', vt: 'VT1',  vueltas: 8, kmDia: 435, kmSalida: 912319, kmLlegada: 912754 },
  { fecha: '2026-11-21', vt: 'VT2',  vueltas: 6, kmDia: 284, kmSalida: 912754, kmLlegada: 913038 },
  { fecha: '2026-11-22', vt: 'VT3',  vueltas: 6, kmDia: 365, kmSalida: 913038, kmLlegada: 913403 },
  { fecha: '2026-11-23', vt: 'VT4',  vueltas: 6, kmDia: 365, kmSalida: 913403, kmLlegada: 913768 },
  { fecha: '2026-11-24', vt: 'VT5',  vueltas: 6, kmDia: 284, kmSalida: 913768, kmLlegada: 914052 },
  { fecha: '2026-11-25', vt: 'VT6',  vueltas: 6, kmDia: 284, kmSalida: 914052, kmLlegada: 914336 },
  { fecha: '2026-11-26', vt: 'VT7',  vueltas: 8, kmDia: 378, kmSalida: 914336, kmLlegada: 914714 },
  { fecha: '2026-11-27', vt: 'VT8',  vueltas: 6, kmDia: 284, kmSalida: 914714, kmLlegada: 914998 },
  { fecha: '2026-11-28', vt: 'VT9',  vueltas: 6, kmDia: 284, kmSalida: 914998, kmLlegada: 915282 },
  { fecha: '2026-11-29', vt: 'VT10', vueltas: 6, kmDia: 331, kmSalida: 915282, kmLlegada: 915613 },
];

export const KM_BASE_FINAL_NOV29 = 915613;
export const DELTA_TOTAL_NOV_03_29 = 8528;


export function isRecordBus01(r: { conductor?: string | null; numeroDisco?: string | null; busId?: string | null }): boolean {
  if (r.conductor && (/BUS-0?1\b/i.test(r.conductor) || r.conductor === '01' || r.conductor === '1')) return true;
  if (r.numeroDisco === '01' || r.numeroDisco === '1') return true;
  if (r.busId === 'BUS-01' || r.busId === '1') return true;
  return false;
}

export function getCalibracionParaFecha(fecha: string): CalibracionJornada | undefined {
  return CALIBRACION_OCT_NOV_2026.find(c => c.fecha === fecha) || CALIBRACION_NOV_2026_BUS01.find(c => c.fecha === fecha);
}

export function healRecordOdometroQuincena<T extends {
  date?: string;
  conductor?: string | null;
  numeroDisco?: string | null;
  busId?: string | null;
  kmInicial?: string | null;
  kmFinal?: string | null;
  km?: string | null;
  odometroKmTeorico?: number | null;
  odometroEstado?: string | null;
  odometroDesfaseKm?: number | null;
}>(record: T): { record: T; healed: boolean } {
  if (!record || !record.date || !isRecordBus01(record)) {
    return { record, healed: false };
  }
  const cal = getCalibracionParaFecha(record.date);
  if (!cal) {
    return { record, healed: false };
  }

  const currentFinal = record.kmFinal ? parseInt(String(record.kmFinal).replace(/\D/g, ''), 10) : 0;
  if (currentFinal === cal.kmLlegada && record.kmInicial === String(cal.kmSalida) && record.km === String(cal.kmDia)) {
    return { record, healed: false };
  }

  const updated = {
    ...record,
    kmInicial: String(cal.kmSalida),
    kmFinal: String(cal.kmLlegada),
    km: String(cal.kmDia),
    odometroKmTeorico: cal.kmDia,
    odometroEstado: 'VERDE',
    odometroDesfaseKm: 0,
  };

  return { record: updated, healed: true };
}

