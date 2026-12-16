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
