import { describe, expect, test } from 'bun:test';
import fs from 'fs';
import path from 'path';
import { recalculateTotalsForSobrante } from '../src/lib/canonical-record-payload';

describe('Edición de Sobrante / Faltante por Socio (v3.61.82)', () => {
  test('1. Con Caja Común (> 0): pasar sobrante de 0 a -6.00 ajusta Producción y Entrega Ayudante sin tocar Entrega Compañía', () => {
    const result = recalculateTotalsForSobrante({
      newSobrante: -6,
      currentSobrante: 0,
      currentProduction: 194.75,
      currentEntregaAyudante: 14,
      cajaComun: 7.75,
      totalGastos: 173,
      tickets: 4.5,
      tripsEfectivoReal: 187,
    });

    expect(result.sobrante).toBe(-6);
    expect(result.production).toBe(188.75); // 187 + 7.75 - 6
    expect(result.entregaAyudante).toBe(8); // 187 - 6 - 173
    expect(result.entregaCompania).toBe(3.25); // 7.75 - 4.50
  });

  test('2. Con Caja Común (> 0): pasar de faltante -6.00 a sobrante +4.50 y luego regresar a 0.00', () => {
    const pasoPositivo = recalculateTotalsForSobrante({
      newSobrante: 4.5,
      currentSobrante: -6,
      currentProduction: 188.75,
      currentEntregaAyudante: 8,
      cajaComun: 7.75,
      totalGastos: 173,
      tickets: 4.5,
      tripsEfectivoReal: 187,
    });

    expect(pasoPositivo.sobrante).toBe(4.5);
    expect(pasoPositivo.production).toBe(199.25); // 187 + 7.75 + 4.50
    expect(pasoPositivo.entregaAyudante).toBe(18.5); // 187 + 4.50 - 173
    expect(pasoPositivo.entregaCompania).toBe(3.25);

    const regresoACero = recalculateTotalsForSobrante({
      newSobrante: 0,
      currentSobrante: 4.5,
      currentProduction: pasoPositivo.production,
      currentEntregaAyudante: pasoPositivo.entregaAyudante,
      cajaComun: 7.75,
      totalGastos: 173,
      tickets: 4.5,
      tripsEfectivoReal: 187,
    });

    expect(regresoACero.sobrante).toBe(0);
    expect(regresoACero.production).toBe(194.75);
    expect(regresoACero.entregaAyudante).toBe(14);
  });

  test('3. Sin Caja Común (=== 0): tickets se descuentan del ayudante y entregaCompania es 0', () => {
    const result = recalculateTotalsForSobrante({
      newSobrante: -12.35,
      currentSobrante: 0,
      currentProduction: 250,
      currentEntregaAyudante: 144,
      cajaComun: 0,
      totalGastos: 100,
      tickets: 6,
      tripsEfectivoReal: 250,
    });

    expect(result.sobrante).toBe(-12.35);
    expect(result.production).toBe(237.65); // 250 - 12.35
    expect(result.entregaAyudante).toBe(131.65); // (250 - 12.35) - (100 + 6)
    expect(result.entregaCompania).toBe(0);
  });

  test('4. Fallback seguro para registros históricos sin trips o sin efectivoReal por vuelta', () => {
    const sinTrips = recalculateTotalsForSobrante({
      newSobrante: -5,
      currentSobrante: 2,
      currentProduction: 302,
      currentEntregaAyudante: 202,
      cajaComun: 20,
      totalGastos: 100,
      tickets: 5,
      tripsEfectivoReal: null,
    });

    // Delta = -5 - 2 = -7
    expect(sinTrips.sobrante).toBe(-5);
    expect(sinTrips.production).toBe(295);
    expect(sinTrips.entregaAyudante).toBe(195);
    expect(sinTrips.entregaCompania).toBe(15);

    const legacyTripsEnCero = recalculateTotalsForSobrante({
      newSobrante: -4.25,
      currentSobrante: 0,
      currentProduction: 220,
      currentEntregaAyudante: 140,
      cajaComun: 0,
      totalGastos: 75,
      tickets: 5,
      tripsEfectivoReal: 0,
    });

    expect(legacyTripsEnCero.production).toBe(215.75);
    expect(legacyTripsEnCero.entregaAyudante).toBe(135.75);
  });

  test('5. Precisión decimal a 2 decimales (evita drift de punto flotante)', () => {
    const result = recalculateTotalsForSobrante({
      newSobrante: 0.1 + 0.2,
      currentSobrante: 0,
      currentProduction: 100.1,
      currentEntregaAyudante: 50.1,
      cajaComun: 10.1,
      totalGastos: 50,
      tickets: 2,
      tripsEfectivoReal: 90,
    });

    expect(result.sobrante).toBe(0.3);
    expect(result.production).toBe(100.4);
    expect(result.entregaAyudante).toBe(40.3);
  });

  test('6. Blindaje de PATCH /api/records y control por rol Socio/Admin en RecordDetail.tsx', () => {
    const routeCode = fs.readFileSync(
      path.join(__dirname, '../src/app/api/records/route.ts'),
      'utf8'
    );
    const detailCode = fs.readFileSync(
      path.join(__dirname, '../src/components/transport/RecordDetail.tsx'),
      'utf8'
    );

    expect(routeCode).toContain('if (recalculateFromSobrante === true)');
    expect(routeCode).toContain('recalculateTotalsForSobrante');
    expect(routeCode).toContain('Number.isFinite(Number(sobrante))');

    expect(detailCode).toContain('showSocioAudit && !editingSobrante');
    expect(detailCode).toContain('showSocioAudit && editingSobrante');
    expect(detailCode).toContain('recalculateFromSobrante: true');
  });
});
