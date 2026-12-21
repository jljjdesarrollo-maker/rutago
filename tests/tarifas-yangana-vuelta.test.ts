import { describe, test, expect } from "bun:test";
import { getParadasByRutaAndTipo, getTarifa, isParadaPrincipal } from "@/lib/tarifas-data";

describe("Tarifas intermedias Yangana → Loja (v3.61.95)", () => {
  const expectedA: Record<string, [number, number]> = {
    "Mal→Peña": [0.75, 0.40],
    "Mal→Land": [0.75, 0.40],
    "Mal→Chorri": [0.75, 0.40],
    "Mal→Nango": [0.75, 0.40],
    "Mal→Porv": [1.00, 0.50],
    "Mal→Gran": [1.10, 0.55],
    "Mal→Yamba": [1.10, 0.55],
    "Mal→Rumi": [1.10, 0.55],
    "Mal→T.Leguas": [1.25, 0.65],
    "Mal→P.Nuevo": [1.25, 0.65],
    "Mal→Caja": [1.50, 0.75],
    "Mal→D.Puen": [1.50, 0.75],
    "Mal→Capulí": [2.00, 1.00],
  };

  const expectedB: Record<string, [number, number]> = {
    "Vilc→S.Pedro": [0.75, 0.40],
    "Vilc→Carar": [0.75, 0.40],
    "Vilc→Cavian": [0.75, 0.40],
    "Vilc→Taxich": [0.75, 0.40],
    "Vilc→Malac": [1.10, 0.55],
    "Vilc→Land": [1.10, 0.55],
    "Vilc→Chorri": [1.25, 0.65],
    "Vilc→Nango": [1.25, 0.65],
    "Vilc→Porv": [1.25, 0.65],
    "Vilc→Gran": [1.50, 0.75],
    "Vilc→Yamba": [1.50, 0.75],
    "Vilc→Rumi": [1.50, 0.75],
    "Vilc→T.Leguas": [1.50, 0.75],
    "Vilc→P.Nuevo": [1.50, 0.75],
    "Vilc→Caja": [2.00, 1.00],
    "Vilc→D.Puen": [2.00, 1.00],
    "Vilc→Capulí": [2.50, 1.25],
  };

  const expectedC: Record<string, [number, number]> = {
    "D.Puen→Loja": [0.75, 0.40],
    "Caja→Loja": [1.25, 0.65],
    "P.Nuevo→Loja": [1.25, 0.65],
    "T.Leguas→Loja": [1.25, 0.65],
    "Rumi→Loja": [1.25, 0.65],
    "Yamba→Loja": [1.25, 0.65],
    "Gran→Loja": [1.40, 0.70],
    "Porv→Loja": [1.40, 0.70],
    "Nango→Loja": [1.50, 0.75],
    "Chorri→Loja": [1.75, 0.90],
    "Land→Loja": [1.75, 0.90],
    "Peña→Loja": [1.75, 0.90],
    "Mal→Loja": [2.00, 1.00],
    "Taxich→Loja": [2.00, 1.00],
    "Cavian→Loja": [2.25, 1.15],
    "Carar→Loja": [2.25, 1.15],
    "S.Pedro→Loja": [2.25, 1.15],
    "Vilc→Loja": [2.50, 1.25],
  };

  const expectedAll = { ...expectedA, ...expectedB, ...expectedC };

  test("incluye los 48 intermedios A+B+C sin duplicados ni precios en $0.00", () => {
    const paradas = getParadasByRutaAndTipo("Loja - Yangana", "vuelta");
    const intermedios = paradas.filter(p => !isParadaPrincipal(p.parada));
    expect(intermedios.length).toBe(48);

    const names = intermedios.map(p => p.parada);
    expect(new Set(names).size).toBe(48);
    expect(names).not.toContain("Mal→LaPeña");

    for (const [parada, [normal, media]] of Object.entries(expectedAll)) {
      const found = intermedios.find(p => p.parada === parada);
      expect(found).toBeDefined();
      expect(found!.normal).toBeCloseTo(normal, 2);
      expect(found!.media).toBeCloseTo(media, 2);
      expect(getTarifa("Loja - Yangana", parada, "vuelta", "normal")).toBeCloseTo(normal, 2);
      expect(getTarifa("Loja - Yangana", parada, "vuelta", "media")).toBeCloseTo(media, 2);
    }
  });

  test("funciona igual cuando se consulta como Yangana - Loja en vuelta", () => {
    const paradas = getParadasByRutaAndTipo("Yangana - Loja", "vuelta");
    const intermedios = paradas.filter(p => !isParadaPrincipal(p.parada));
    expect(intermedios.length).toBe(48);
    expect(intermedios.every(p => p.normal > 0 && p.media > 0)).toBe(true);
    expect(paradas.find(p => p.parada === "Mal→Loja")?.normal).toBe(2.0);
    expect(paradas.find(p => p.parada === "Vilc→Loja")?.normal).toBe(2.5);
    expect(paradas.find(p => p.parada === "Vilc→S.Pedro")?.normal).toBe(0.75);
    expect(paradas.find(p => p.parada === "Mal→Peña")?.normal).toBe(0.75);
  });

  test("preserva paradas directas de vuelta y tarifas de ida sin regresiones", () => {
    const vuelta = getParadasByRutaAndTipo("Loja - Yangana", "vuelta");
    expect(vuelta.find(p => p.parada === "Yangana")?.normal).toBe(0);
    expect(vuelta.find(p => p.parada === "Suro")?.normal).toBe(0.75);
    expect(vuelta.find(p => p.parada === "Loja")?.normal).toBe(3.75);

    const ida = getParadasByRutaAndTipo("Loja - Yangana", "ida");
    expect(ida.every(p => p.normal > 0 && p.media > 0)).toBe(true);
  });
});
