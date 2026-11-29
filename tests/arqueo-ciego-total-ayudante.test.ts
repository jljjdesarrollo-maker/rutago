import { describe, test, expect } from 'bun:test';
import fs from 'fs';
import path from 'path';

const transportDir = path.join(__dirname, '../src/components/transport');
const readComponent = (name: string) => fs.readFileSync(path.join(transportDir, name), 'utf8');

describe('🛡️ BLINDAJE TOTAL DE ARQUEO CIEGO PARA EL ROL DE AYUDANTE (v3.61.81)', () => {
  test('1. TicketScreen.tsx no muestra acumulado vendido ($totalHoy) ni conteo de boletos al ayudante', () => {
    const code = readComponent('TicketScreen.tsx');
    expect(code).not.toContain('${totalHoy.toFixed(2)}');
    expect(code).not.toContain('{ventasHoy} bol');
    expect(code).not.toContain('${lastSale.monto.toFixed(2)}');
    expect(code).toContain('En venta');
    expect(code).toContain('Arqueo ciego');
    expect(code).toContain('Boleto registrado');
    // Conserva la actualización optimista de estado interna exigida por Fase 4
    expect(code).toContain('setVentasHoy(prev => prev + cantidadEfectiva);');
    expect(code).toContain('setTotalHoy(prev => prev + montoCobradoEfectivo);');
  });

  test('2. FrecuenciaSelector.tsx oculta totalRecaudado y ventasCount en tarjetas y Hero del ayudante', () => {
    const code = readComponent('FrecuenciaSelector.tsx');
    expect(code).not.toContain('estado.totalRecaudado.toFixed');
    expect(code).not.toContain('{estado.ventasCount} boleto');
    expect(code).not.toContain('Total Boletos');
    expect(code).not.toContain('Total Recaudado');
    expect(code).toContain('Venta en curso · Cierre ciego al finalizar');
    expect(code).toContain('Ef. Declarado:');
    expect(code).toContain('CC Ofic. (ret.):');
    expect(code).toContain('valor retenido en oficina, no se entrega al ayudante en efectivo');
  });

  test('3. ArqueoScreen.tsx mantiene comprobante neutro y aclara retención de Caja Común sin prometer revelar cuadre', () => {
    const code = readComponent('ArqueoScreen.tsx');
    expect(code).toContain('Comprobante de Recaudación');
    expect(code).toContain('Efectivo Declarado:');
    expect(code).toContain('no sumado a tu efectivo en mano');
    expect(code).not.toContain('revelará el cuadre');
    expect(code).not.toContain('confrontará la caja');
  });

  test('4. ArqueoGeneralScreen.tsx oculta columnas Sistema, Dif., Total Sistema y Diferencia vs Sistema al ayudante pero preserva payload al Socio', () => {
    const code = readComponent('ArqueoGeneralScreen.tsx');
    expect(code).not.toContain('${totalIngresosAuto.toFixed(2)}');
    expect(code).not.toContain('Total Sistema');
    expect(code).not.toContain('Diferencia global');
    expect(code).not.toContain('Diferencia vs Sistema');
    expect(code).not.toContain('{totalVentas} boletos vendidos');
    expect(code).not.toContain('f.totalRecaudado.toFixed');
    expect(code).not.toContain('f.diferencia.toFixed');
    expect(code).toContain('Ingresos Declarados por Frecuencia');
    expect(code).toContain('Total Efectivo Contado en Mano');
    expect(code).toContain('Caja Común (Ofi. Loja, retenido):');
    // Auditoría del Socio preservada intacta en buildCanonicalRecordPayload
    expect(code).toContain('income: f.totalRecaudado,');
    expect(code).toContain('efectivoReal: f.efectivoContado,');
    expect(code).toContain('boletos: f.ventasCount || 0,');
  });

  test('5. AyudanteJornadaCard.tsx no suma ventas abiertas de totalRecaudado ni muestra conteo de pasajeros', () => {
    const code = readComponent('AyudanteJornadaCard.tsx');
    expect(code).not.toContain('curr.totalRecaudado');
    expect(code).not.toContain('{resumenTurno.totalBoletos}');
    expect(code).toContain('DECLARADO EN ARQUEOS');
    expect(code).toContain('Arqueo ciego activo');
  });

  test('6. SyncScreen.tsx oculta el monto individual cobrado de las ventas pendientes', () => {
    const code = readComponent('SyncScreen.tsx');
    expect(code).not.toContain('(v.cobrado ?? 0).toFixed(2)');
  });
});
