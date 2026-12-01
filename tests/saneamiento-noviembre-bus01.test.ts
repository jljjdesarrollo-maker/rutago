import { describe, it, expect } from 'bun:test';
import fs from 'fs';
import path from 'path';
import {
  CALIBRACION_NOV_2026_BUS01,
  KM_BASE_FINAL_NOV02,
  KM_BASE_FINAL_NOV29,
  DELTA_TOTAL_NOV_03_29,
  healRecordOdometroQuincena,
  getCalibracionParaFecha,
} from '../src/lib/odometro-calibracion-quincena';

describe('🏛️ SANEAMIENTO OFICIAL DE ODÓMETROS UNIDAD 01 (03-NOV A 29-NOV 2026, v3.61.83)', () => {
  it('1. Debe contener las 26 jornadas registradas entre el 03/11 y el 29/11 (10/11 sin registro)', () => {
    expect(CALIBRACION_NOV_2026_BUS01.length).toBe(26);
    expect(CALIBRACION_NOV_2026_BUS01[0].fecha).toBe('2026-11-03');
    expect(CALIBRACION_NOV_2026_BUS01[25].fecha).toBe('2026-11-29');
    expect(getCalibracionParaFecha('2026-11-10')).toBeUndefined();
  });

  it('2. Continuidad exacta desde el cierre del 02/11 (907,085 km) hasta el cierre real del 29/11 (915,613 km)', () => {
    expect(CALIBRACION_NOV_2026_BUS01[0].kmSalida).toBe(KM_BASE_FINAL_NOV02);
    expect(CALIBRACION_NOV_2026_BUS01[0].kmSalida).toBe(907085);
    expect(CALIBRACION_NOV_2026_BUS01[25].kmLlegada).toBe(KM_BASE_FINAL_NOV29);
    expect(CALIBRACION_NOV_2026_BUS01[25].kmLlegada).toBe(915613);
    expect(KM_BASE_FINAL_NOV29 - KM_BASE_FINAL_NOV02).toBe(DELTA_TOTAL_NOV_03_29);
  });

  it('3. La suma diaria equivale exactamente a 8,528 km y mantiene continuidad ininterrumpida día a día', () => {
    const suma = CALIBRACION_NOV_2026_BUS01.reduce((acc, j) => acc + j.kmDia, 0);
    expect(suma).toBe(8528);

    for (let i = 0; i < CALIBRACION_NOV_2026_BUS01.length; i++) {
      const curr = CALIBRACION_NOV_2026_BUS01[i];
      expect(curr.kmLlegada).toBe(curr.kmSalida + curr.kmDia);
      if (i > 0) {
        expect(curr.kmSalida).toBe(CALIBRACION_NOV_2026_BUS01[i - 1].kmLlegada);
      }
    }
  });

  it('4. healRecordOdometroQuincena sanea automáticamente registros reales desfasados (03/11, 07/11, 21/11, 29/11)', () => {
    const nov03 = healRecordOdometroQuincena({
      id: 'cmw2wz88g000kjx08j7m21024',
      date: '2026-11-03',
      conductor: 'BUS-01 - JHONY BOLÍVAR SÁNCHEZ SALINAS',
      kmInicial: '901490',
      kmFinal: '901826',
      km: '336',
    });
    expect(nov03.healed).toBe(true);
    expect(nov03.record.kmInicial).toBe('907085');
    expect(nov03.record.kmFinal).toBe('907463');
    expect(nov03.record.km).toBe('378');

    const nov21 = healRecordOdometroQuincena({
      id: 'cmx2171hw0000l508xytwr4jf',
      date: '2026-11-21',
      conductor: 'BUS-01 - Jorge Patiño',
      kmInicial: '903556',
      kmFinal: '903598',
      km: '42',
    });
    expect(nov21.healed).toBe(true);
    expect(nov21.record.kmInicial).toBe('912754');
    expect(nov21.record.kmFinal).toBe('913038');
    expect(nov21.record.km).toBe('284');

    const nov29 = healRecordOdometroQuincena({
      id: 'cmx39332t0000l907oc5p2yxa',
      date: '2026-11-29',
      conductor: 'BUS-01 - Jorge Patiño',
      kmInicial: '901960',
      kmFinal: '902254',
      km: '294',
    });
    expect(nov29.healed).toBe(true);
    expect(nov29.record.kmInicial).toBe('915282');
    expect(nov29.record.kmFinal).toBe('915613');
    expect(nov29.record.km).toBe('331');
  });

  it('5. ArqueoGeneralScreen no descarta registros de PostgreSQL con formato "BUS-01 - Conductor" ni prioriza caché local obsoleta', () => {
    const arqCode = fs.readFileSync(
      path.join(__dirname, '../src/components/transport/ArqueoGeneralScreen.tsx'),
      'utf8'
    );
    expect(arqCode).toContain('rConductor.startsWith(`BUS-${targetDisco}`)');
    expect(arqCode).toContain('/api/records?limit=90&busId=${encodeURIComponent(targetBusId)}');
    expect(arqCode).toContain('return kmB - kmA;');
  });
});
