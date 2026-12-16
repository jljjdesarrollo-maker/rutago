export type OficinaId = 'vilcabamba' | 'malacatos';

export interface OficinaConfig {
  id: OficinaId;
  nombre: string; // "Oficina Vilcabamba" | "Oficina Malacatos"
  nombreCorto: string; // "Vilcabamba" | "Malacatos"
}

export const OFICINAS_CATALOGO: Record<OficinaId, OficinaConfig> = {
  vilcabamba: {
    id: 'vilcabamba',
    nombre: 'Oficina Vilcabamba',
    nombreCorto: 'Vilcabamba',
  },
  malacatos: {
    id: 'malacatos',
    nombre: 'Oficina Malacatos',
    nombreCorto: 'Malacatos',
  },
};

/**
 * Determina qué oficinas (con entrega de efectivo en mano al ayudante)
 * corresponden a la ruta y dirección de la frecuencia, en orden real de paso:
 * - El Tambo (ida o vuelta): solo Malacatos (no pasa por Vilcabamba)
 * - Loja -> Vilcabamba (ida): solo Malacatos (Loja va en Caja Común al cierre)
 * - Vilcabamba -> Loja (vuelta): Vilcabamba al salir, luego Malacatos (17-20 min después)
 * - Yangana / Zahuayco / La Elvira:
 *     - ida (desde Loja): Malacatos -> Vilcabamba
 *     - vuelta (hacia Loja): Vilcabamba -> Malacatos
 */
export function getOficinasEfectivoPorRuta(
  ruta: string,
  direccion?: string | null
): OficinaConfig[] {
  const r = (ruta || '').trim().toLowerCase();
  const dir = (direccion || '').trim().toLowerCase();

  if (!r) return [];

  // El Tambo ramifica en Malacatos y nunca pasa por Vilcabamba
  if (r.includes('tambo')) {
    return [OFICINAS_CATALOGO.malacatos];
  }

  // Determinar si el viaje va hacia Loja (vuelta semántica) o sale de Loja (ida semántica)
  const haciaLoja =
    dir === 'vuelta' ||
    (!r.startsWith('loja') && r.includes('loja'));

  // Rutas extendidas más allá de Vilcabamba pasan por ambas oficinas
  if (r.includes('yangana') || r.includes('zahuayco') || r.includes('elvira')) {
    return haciaLoja
      ? [OFICINAS_CATALOGO.vilcabamba, OFICINAS_CATALOGO.malacatos]
      : [OFICINAS_CATALOGO.malacatos, OFICINAS_CATALOGO.vilcabamba];
  }

  // Troncal Loja <-> Vilcabamba
  if (r.includes('vilcabamba')) {
    return haciaLoja
      ? [OFICINAS_CATALOGO.vilcabamba, OFICINAS_CATALOGO.malacatos]
      : [OFICINAS_CATALOGO.malacatos];
  }

  return [OFICINAS_CATALOGO.malacatos, OFICINAS_CATALOGO.vilcabamba];
}

/**
 * Formatea la etiqueta que se guarda en `VentaBoleto.parada`
 * Ej.: "Oficina Vilcabamba (4 bol.)" | "Oficina Vilcabamba · Adicional (1 bol.)"
 */
export function formatParadaOficina(
  oficina: OficinaConfig | OficinaId,
  cantidadBoletos?: number | null,
  esAdicional = false
): string {
  const cfg = typeof oficina === 'string' ? OFICINAS_CATALOGO[oficina] : oficina;
  const base = esAdicional ? `${cfg.nombre} · Adicional` : cfg.nombre;
  const cant = typeof cantidadBoletos === 'number' && Number.isFinite(cantidadBoletos)
    ? Math.floor(cantidadBoletos)
    : 0;
  if (cant > 0) {
    return `${base} (${cant} bol.)`;
  }
  return base;
}

/**
 * Identifica si una venta corresponde a entrega de efectivo en oficina (Vilcabamba / Malacatos).
 */
export function isVentaOficina(venta: {
  pasajeroTipo?: string | null;
  parada?: string | null;
}): boolean {
  if (!venta) return false;
  if ((venta.pasajeroTipo || '').trim().toLowerCase() === 'oficina') {
    return true;
  }
  const parada = (venta.parada || '').trim().toLowerCase();
  return (
    parada.startsWith('oficina vilcabamba') ||
    parada.startsWith('oficina malacatos')
  );
}

/**
 * Detecta a qué oficina pertenece una venta registrada.
 */
export function getOficinaIdFromVenta(venta: {
  pasajeroTipo?: string | null;
  parada?: string | null;
}): OficinaId | null {
  if (!isVentaOficina(venta)) return null;
  const parada = (venta.parada || '').toLowerCase();
  if (parada.includes('vilcabamba')) return 'vilcabamba';
  if (parada.includes('malacatos')) return 'malacatos';
  return null;
}

/**
 * Extrae el número real de boletos que representa un registro.
 * Para boletos normales/media en ruta siempre retorna 1.
 * Para entregas de oficina con "(N bol.)" en `parada`, retorna N (mínimo 1).
 */
export function getBoletosCountFromVenta(venta: {
  pasajeroTipo?: string | null;
  parada?: string | null;
}): number {
  if (!isVentaOficina(venta)) return 1;
  const match = (venta.parada || '').match(/\((\d+)\s*bol\.\)/i);
  if (match && match[1]) {
    const parsed = parseInt(match[1], 10);
    if (!isNaN(parsed) && parsed > 0) return parsed;
  }
  return 1;
}

/**
 * Suma el total de boletos reales de una lista de ventas (ruta + oficinas).
 */
export function sumBoletosFromVentas(
  ventas: Array<{ pasajeroTipo?: string | null; parada?: string | null }>
): number {
  return ventas.reduce((sum, v) => sum + getBoletosCountFromVenta(v), 0);
}
