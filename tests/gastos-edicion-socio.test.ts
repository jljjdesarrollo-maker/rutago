import { describe, expect, test } from 'bun:test';
import fs from 'fs';
import path from 'path';
import {
  sanitizeEditableExpenses,
  recalculateTotalsForExpenses,
} from '../src/lib/canonical-record-payload';

describe('Edición y Eliminación Segura de Gastos de Ruta por Socio/Admin (v3.61.88)', () => {
  test('1. Eliminar los dos gastos erróneos ($30 + $20 = $50) con Caja Común > 0 recalcula totalGastos y entregaAyudante sin tocar Producción ni Entrega Compañía', () => {
    const initialExpenses = [
      { description: 'Combustible', amount: 45 },
      { description: 'Chofer día anterior del 01/11', amount: 30 },
      { description: 'Ayudante día anterior del 01/11', amount: 20 },
      { description: 'Alimentación', amount: 15 },
    ];
    const sanitized = sanitizeEditableExpenses(
      initialExpenses.filter(
        (e) =>
          e.description !== 'Chofer día anterior del 01/11' &&
          e.description !== 'Ayudante día anterior del 01/11'
      )
    );
    expect(sanitized.valid).toBe(true);
    expect(sanitized.expenses).toHaveLength(2);

    const result = recalculateTotalsForExpenses({
      expenses: sanitized.expenses,
      currentTotalGastos: 110, // 45 + 30 + 20 + 15
      currentProduction: 250, // efectivoReal (230) + cajaComun (20) + sobrante (0)
      currentEntregaAyudante: 120, // 230 + 0 - 110
      cajaComun: 20,
      sobrante: 0,
      tickets: 4,
      tripsEfectivoReal: 230,
    });

    expect(result.totalGastos).toBe(60); // 110 - 50
    expect(result.entregaAyudante).toBe(170); // 120 + 50
    expect(result.production).toBe(250);
    expect(result.entregaCompania).toBe(16); // 20 - 4
  });

  test('2. Sin Caja Común (=== 0): tickets se siguen descontando al ayudante al eliminar o editar gastos', () => {
    const sanitized = sanitizeEditableExpenses([
      { description: 'Combustible', amount: '65.50' },
    ]);
    expect(sanitized.valid).toBe(true);

    const result = recalculateTotalsForExpenses({
      expenses: sanitized.expenses,
      currentTotalGastos: 115.5,
      currentProduction: 280,
      currentEntregaAyudante: 158.5, // 280 - (115.5 + 6)
      cajaComun: 0,
      sobrante: 0,
      tickets: 6,
      tripsEfectivoReal: 280,
    });

    expect(result.totalGastos).toBe(65.5);
    expect(result.entregaAyudante).toBe(208.5); // 280 - (65.5 + 6)
    expect(result.production).toBe(280);
    expect(result.entregaCompania).toBe(0);
  });

  test('3. Eliminar todos los gastos deja totalGastos en $0.00 y preserva sobrante/faltante existente', () => {
    const sanitized = sanitizeEditableExpenses([]);
    expect(sanitized.valid).toBe(true);
    expect(sanitized.expenses).toEqual([]);

    const result = recalculateTotalsForExpenses({
      expenses: sanitized.expenses,
      currentTotalGastos: 50,
      currentProduction: 194,
      currentEntregaAyudante: 144,
      cajaComun: 10,
      sobrante: -6,
      tickets: 2,
      tripsEfectivoReal: 190,
    });

    expect(result.totalGastos).toBe(0);
    expect(result.entregaAyudante).toBe(184); // 190 + (-6) - 0
    expect(result.production).toBe(194);
    expect(result.entregaCompania).toBe(8);
  });

  test('4. Fallback seguro para registros históricos sin trips aplica delta exacto a entregaAyudante', () => {
    const sanitized = sanitizeEditableExpenses([
      { description: 'Peaje', amount: 12.25 },
    ]);
    expect(sanitized.valid).toBe(true);

    const result = recalculateTotalsForExpenses({
      expenses: sanitized.expenses,
      currentTotalGastos: 62.25,
      currentProduction: 300,
      currentEntregaAyudante: 217.75,
      cajaComun: 20,
      sobrante: 0,
      tickets: 5,
      tripsEfectivoReal: null,
    });

    expect(result.totalGastos).toBe(12.25);
    expect(result.entregaAyudante).toBe(267.75); // 217.75 + (62.25 - 12.25)
    expect(result.production).toBe(300);
    expect(result.entregaCompania).toBe(15);
  });

  test('5. Validación estricta: rechaza descripciones vacías, montos negativos o no numéricos y soporta coma decimal', () => {
    const emptyDesc = sanitizeEditableExpenses([{ description: '   ', amount: 10 }]);
    expect(emptyDesc.valid).toBe(false);

    const negativeAmt = sanitizeEditableExpenses([{ description: 'Peaje', amount: -5 }]);
    expect(negativeAmt.valid).toBe(false);

    const invalidAmt = sanitizeEditableExpenses([{ description: 'Peaje', amount: 'abc' }]);
    expect(invalidAmt.valid).toBe(false);

    const validComma = sanitizeEditableExpenses([
      { description: '  Peaje Loja  ', amount: '12,345' },
      { description: 'Arrastre déficit previo', amount: 99 },
    ]);
    expect(validComma.valid).toBe(true);
    expect(validComma.expenses).toEqual([{ description: 'Peaje Loja', amount: 12.35 }]);
  });

  test('6. Blindaje de transacción atómica en PATCH /api/records y control Socio/Admin en RecordDetail.tsx', () => {
    const routeCode = fs.readFileSync(
      path.join(__dirname, '../src/app/api/records/route.ts'),
      'utf8'
    );
    const detailCode = fs.readFileSync(
      path.join(__dirname, '../src/components/transport/RecordDetail.tsx'),
      'utf8'
    );

    expect(routeCode).toContain('if (recalculateFromExpenses === true)');
    expect(routeCode).toContain('sanitizeEditableExpenses');
    expect(routeCode).toContain('recalculateTotalsForExpenses');
    expect(routeCode).toContain('db.$transaction');
    expect(detailCode).toContain('showSocioAudit && !editingExpenses');
    expect(detailCode).toContain('showSocioAudit && editingExpenses');
    expect(detailCode).toContain('recalculateFromExpenses: true');
  });
});
