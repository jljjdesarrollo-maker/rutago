import { describe, it, expect } from 'bun:test';
import {
  getOficinasEfectivoPorRuta,
  formatParadaOficina,
  isVentaOficina,
  getOficinaIdFromVenta,
  getBoletosCountFromVenta,
  sumBoletosFromVentas,
} from '../src/lib/oficinas-venta-helper';

describe('Registro de Efectivo por Oficinas (Vilcabamba / Malacatos)', () => {
  it('El Tambo (ida o vuelta) habilita únicamente Oficina Malacatos', () => {
    const ida = getOficinasEfectivoPorRuta('Loja - El Tambo', 'ida');
    const vuelta = getOficinasEfectivoPorRuta('El Tambo - Loja', 'vuelta');
    expect(ida.map(o => o.id)).toEqual(['malacatos']);
    expect(vuelta.map(o => o.id)).toEqual(['malacatos']);
  });

  it('Loja -> Vilcabamba (ida) habilita solo Oficina Malacatos; Vilcabamba -> Loja (vuelta) habilita Vilcabamba y luego Malacatos', () => {
    const ida = getOficinasEfectivoPorRuta('Loja - Vilcabamba', 'ida');
    const vuelta = getOficinasEfectivoPorRuta('Vilcabamba - Loja', 'vuelta');
    const vueltaNorm = getOficinasEfectivoPorRuta('Loja - Vilcabamba', 'vuelta');

    expect(ida.map(o => o.id)).toEqual(['malacatos']);
    expect(vuelta.map(o => o.id)).toEqual(['vilcabamba', 'malacatos']);
    expect(vueltaNorm.map(o => o.id)).toEqual(['vilcabamba', 'malacatos']);
  });

  it('Rutas extendidas (Yangana, Zahuayco, La Elvira) respetan el orden de paso según sentido', () => {
    expect(getOficinasEfectivoPorRuta('Loja - Yangana', 'ida').map(o => o.id)).toEqual(['malacatos', 'vilcabamba']);
    expect(getOficinasEfectivoPorRuta('Yangana - Loja', 'vuelta').map(o => o.id)).toEqual(['vilcabamba', 'malacatos']);
    expect(getOficinasEfectivoPorRuta('Loja - Zahuayco', 'ida').map(o => o.id)).toEqual(['malacatos', 'vilcabamba']);
    expect(getOficinasEfectivoPorRuta('La Elvira - Loja', 'vuelta').map(o => o.id)).toEqual(['vilcabamba', 'malacatos']);
  });

  it('Formatea etiquetas de oficina y adicionales y extrae el conteo real de boletos', () => {
    const normal = formatParadaOficina('vilcabamba', 4, false);
    const adic = formatParadaOficina('malacatos', 2, true);
    const sinBoletos = formatParadaOficina('malacatos', undefined, false);

    expect(normal).toBe('Oficina Vilcabamba (4 bol.)');
    expect(adic).toBe('Oficina Malacatos · Adicional (2 bol.)');
    expect(sinBoletos).toBe('Oficina Malacatos');

    const vNormal = { pasajeroTipo: 'oficina', parada: normal };
    const vAdic = { pasajeroTipo: 'oficina', parada: adic };
    const vSinNum = { pasajeroTipo: 'normal', parada: sinBoletos };
    const vRuta = { pasajeroTipo: 'normal', parada: 'Malacatos' };

    expect(isVentaOficina(vNormal)).toBe(true);
    expect(isVentaOficina(vSinNum)).toBe(true);
    expect(isVentaOficina(vRuta)).toBe(false);

    expect(getOficinaIdFromVenta(vNormal)).toBe('vilcabamba');
    expect(getOficinaIdFromVenta(vAdic)).toBe('malacatos');
    expect(getOficinaIdFromVenta(vRuta)).toBeNull();

    expect(getBoletosCountFromVenta(vNormal)).toBe(4);
    expect(getBoletosCountFromVenta(vAdic)).toBe(2);
    expect(getBoletosCountFromVenta(vSinNum)).toBe(1);
    expect(getBoletosCountFromVenta(vRuta)).toBe(1);

    expect(sumBoletosFromVentas([vNormal, vAdic, vRuta])).toBe(7);
  });
});

import fs from 'fs';
import path from 'path';

describe('Integración UI y Auditoría Antifraude de Oficinas (v3.61.93)', () => {
  it('TicketScreen respeta Arqueo Ciego, omite impresión/Viaje Gratis y protege contra duplicados por olvido', () => {
    const code = fs.readFileSync(path.join(__dirname, '../src/components/transport/TicketScreen.tsx'), 'utf8');
    expect(code).toContain('getOficinasEfectivoPorRuta');
    expect(code).toContain('confirmAdicionalOficina');
    expect(code).toContain("pasajeroTipo: 'oficina'");
    expect(code).toContain('Ciego ✓');
    // Verifica que handleRegistrarOficina no llama a printTicket ni incrementa contadorVentasFrecuencia
    const regBlock = code.slice(code.indexOf('const handleRegistrarOficina'), code.indexOf('const direccionLabel'));
    expect(regBlock).not.toContain('printTicket');
    expect(regBlock).not.toContain('setContadorVentasFrecuencia');
    expect(regBlock).not.toContain('incrementParadaFrec');
  });

  it('VentasReviewScreen identifica Ventanilla Oficina y excluye falsas alertas >$10 y ráfagas', () => {
    const code = fs.readFileSync(path.join(__dirname, '../src/components/transport/VentasReviewScreen.tsx'), 'utf8');
    expect(code).toContain('isVentaOficina');
    expect(code).toContain('getBoletosCountFromVenta');
    expect(code).toContain('!esOficina && b.cobrado > 10');
    expect(code).toContain("esOficina ? 'Oficina'");
  });
});

import {
  matchVentasForTrip,
  resolveCanonicalTripIncomeFromVentas,
} from '../src/lib/reconcile-ventas-trips';

describe('Conciliación Backend, Exportación CSV y Contadores Secundarios de Oficinas (v3.61.94)', () => {
  it('matchVentasForTrip y resolveCanonicalTripIncomeFromVentas conservan el conteo real N de boletos de oficina', () => {
    const ventas = [
      {
        vtCode: 'VT01',
        frecuenciaId: 'VT1_frec_1',
        fecha: '2026-12-16',
        fechaOperacion: '2026-12-16',
        cobrado: 10.0,
        pasajeroTipo: 'oficina',
        parada: 'Oficina Vilcabamba (4 bol.)',
        frecuencia: { hora: '07:00' },
      },
      {
        vtCode: 'VT01',
        frecuenciaId: 'VT1_frec_1',
        fecha: '2026-12-16',
        fechaOperacion: '2026-12-16',
        cobrado: 5.0,
        pasajeroTipo: 'oficina',
        parada: 'Oficina Malacatos · Adicional (2 bol.)',
        frecuencia: { hora: '07:00' },
      },
      {
        vtCode: 'VT01',
        frecuenciaId: 'VT1_frec_1',
        fecha: '2026-12-16',
        fechaOperacion: '2026-12-16',
        cobrado: 2.5,
        pasajeroTipo: 'normal',
        parada: 'Vilcabamba',
        frecuencia: { hora: '07:00' },
      },
      {
        vtCode: 'VT01',
        frecuenciaId: 'VT1_frec_1',
        fecha: '2026-12-16',
        fechaOperacion: '2026-12-16',
        cobrado: 1.25,
        pasajeroTipo: 'media',
        parada: 'Malacatos',
        frecuencia: { hora: '07:00' },
      },
    ];

    const matched = matchVentasForTrip(ventas, '2026-12-16', 'VT1', '07:00', 1);
    expect(matched.count).toBe(8);
    expect(matched.sumCobrado).toBe(18.75);

    const resolvedExact = resolveCanonicalTripIncomeFromVentas(18.75, 18.75, 8, 'frecuencia', matched);
    expect(resolvedExact.income).toBe(18.75);
    expect(resolvedExact.boletos).toBe(8);
    expect(resolvedExact.changed).toBe(false);

    const resolvedHealed = resolveCanonicalTripIncomeFromVentas(18.75, 18.75, 4, 'frecuencia', matched);
    expect(resolvedHealed.boletos).toBe(8);
    expect(resolvedHealed.changed).toBe(true);
  });

  it('/api/records selecciona pasajeroTipo y parada de VentaBoleto para conciliación exacta', () => {
    const code = fs.readFileSync(path.join(__dirname, '../src/app/api/records/route.ts'), 'utf8');
    const pasajeroTipoMatches = code.match(/pasajeroTipo:\s*true/g) || [];
    const paradaMatches = code.match(/parada:\s*true/g) || [];
    expect(pasajeroTipoMatches.length).toBeGreaterThanOrEqual(2);
    expect(paradaMatches.length).toBeGreaterThanOrEqual(2);
  });

  it('VentasReviewScreen CSV, CloseFrequencyScreen y FrecuenciaSelector usan conteo real de boletos de oficina', () => {
    const review = fs.readFileSync(path.join(__dirname, '../src/components/transport/VentasReviewScreen.tsx'), 'utf8');
    const close = fs.readFileSync(path.join(__dirname, '../src/components/transport/CloseFrequencyScreen.tsx'), 'utf8');
    const selector = fs.readFileSync(path.join(__dirname, '../src/components/transport/FrecuenciaSelector.tsx'), 'utf8');

    expect(review).toContain('Cantidad_Boletos');
    expect(review).toContain('const cantBoletos = getBoletosCountFromVenta(v);');
    expect(close).toContain('sumBoletosFromVentas(ventas)');
    expect(close).toContain('isVentaOficina');
    expect(selector).toContain('sumBoletosFromVentas(ventas)');
  });
});
