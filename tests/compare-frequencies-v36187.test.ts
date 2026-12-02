import { describe, it, expect } from 'bun:test';
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  buildOfficialFrequencyCatalog,
  buildOfficialVTCatalog,
  calcFrequencyStats,
  calcVTStats,
  computeTopAlternatives,
  evaluateComparison,
  getDayOfWeek,
  getWeekSegment,
  type CompareDailyRecordInput,
} from '../src/lib/compare-frequencies-engine';

const ROOT_DIR = join(__dirname, '..');

function makeRecord(
  date: string,
  vtCode: string,
  trips: Array<{
    from: string;
    to: string;
    time: string;
    efectivoReal: number;
    cajaComunMonto?: number;
    tipo?: string;
  }>
): CompareDailyRecordInput {
  return {
    id: `rec-${date}-${vtCode}`,
    date,
    vtCode,
    trips: trips.map((t) => ({
      routeFrom: t.from,
      routeTo: t.to,
      time: t.time,
      efectivoReal: t.efectivoReal,
      cajaComunMonto: t.cajaComunMonto ?? 0,
      tipo: t.tipo ?? 'frecuencia',
    })),
  };
}

describe('📊 Comparador de Frecuencias v3.61.87 — Catálogo Completo VT, Mediana USD y Top 3', () => {
  it('1. Catálogo oficial expone exactamente 96 frecuencias troncales (15 VTs), 18 alimentadoras (P1-P3) y 114 totales', () => {
    const troncales = buildOfficialFrequencyCatalog([], 'TRONCAL_VT');
    const alimentadores = buildOfficialFrequencyCatalog([], 'ALIMENTADOR_P');
    const todos = buildOfficialFrequencyCatalog([], 'TODOS');

    expect(troncales.length).toBe(96);
    expect(alimentadores.length).toBe(18);
    expect(todos.length).toBe(114);

    const sampleVt7 = troncales.find((f) => f.vtCode === 'VT7' && f.time === '06:25');
    expect(sampleVt7).toBeDefined();
    expect(sampleVt7?.label).toBe('[VT7] 06:25 Loja → Vilcabamba');

    const vtsTroncales = buildOfficialVTCatalog([], 'TRONCAL_VT');
    const vtsTodos = buildOfficialVTCatalog([], 'TODOS');
    expect(vtsTroncales.length).toBe(15);
    expect(vtsTodos.length).toBe(18);
  });

  it('2. Calcula Mediana, Promedio y Rango Mín/Máx resistiendo feriados atípicos y excluyendo no_realizada', () => {
    const wedDates = ['2026-10-28', '2026-11-04', '2026-11-11', '2026-11-18', '2026-11-25'];
    const amounts = [40, 42, 44, 46, 250];
    const records: CompareDailyRecordInput[] = wedDates.map((d, idx) =>
      makeRecord(d, 'VT7', [
        { from: 'Loja', to: 'Vilcabamba', time: '06:25', efectivoReal: amounts[idx] - 10, cajaComunMonto: 10 },
        { from: 'Vilcabamba', to: 'Loja', time: '08:50', efectivoReal: 0, tipo: 'no_realizada' },
      ])
    );

    const wedDay = getDayOfWeek('2026-12-02');
    expect(wedDay).toBe(3);

    const stats = calcFrequencyStats(records, 'Loja', 'Vilcabamba', '06:25', wedDay);
    expect(stats.count).toBe(5);
    expect(stats.countByDay).toBe(5);
    expect(stats.medianEfectivoByDay).toBe(44);
    expect(stats.avgEfectivoByDay).toBe(84.4);
    expect(stats.minEfectivo).toBe(40);
    expect(stats.maxEfectivo).toBe(250);

    const statsNoReal = calcFrequencyStats(records, 'Vilcabamba', 'Loja', '08:50', wedDay);
    expect(statsNoReal.count).toBe(0);

    const catalog = buildOfficialFrequencyCatalog(records, 'TRONCAL_VT');
    const vt7Slot = catalog.find((c) => c.time === '06:25' && c.from === 'Loja');
    expect(vt7Slot?.recordsCount).toBe(5);
    expect(vt7Slot?.medianEfectivo).toBe(44);
  });

  it('3. Jerarquía de decisión en 3 niveles (Día Exacto -> Segmento Lun-Jue/Vie-Dom -> General) y formato 100% USD', () => {
    const records: CompareDailyRecordInput[] = [
      makeRecord('2026-11-02', 'VT7', [{ from: 'Loja', to: 'Vilcabamba', time: '06:25', efectivoReal: 35 }]),
      makeRecord('2026-11-03', 'VT7', [{ from: 'Loja', to: 'Vilcabamba', time: '06:25', efectivoReal: 38 }]),
      makeRecord('2026-11-09', 'VT7', [{ from: 'Loja', to: 'Vilcabamba', time: '06:25', efectivoReal: 40 }]),
      makeRecord('2026-11-07', 'VT7', [{ from: 'Loja', to: 'Vilcabamba', time: '06:25', efectivoReal: 95 }]),

      makeRecord('2026-11-02', 'VT9', [{ from: 'Loja', to: 'Vilcabamba', time: '07:15', efectivoReal: 55 }]),
      makeRecord('2026-11-03', 'VT9', [{ from: 'Loja', to: 'Vilcabamba', time: '07:15', efectivoReal: 58 }]),
      makeRecord('2026-11-10', 'VT9', [{ from: 'Loja', to: 'Vilcabamba', time: '07:15', efectivoReal: 60 }]),
      makeRecord('2026-11-08', 'VT9', [{ from: 'Loja', to: 'Vilcabamba', time: '07:15', efectivoReal: 45 }]),
    ];

    const wedDay = getDayOfWeek('2026-12-02');
    const segment = getWeekSegment(wedDay);
    expect(segment).toBe('LUN_JUE');

    const s1 = calcFrequencyStats(records, 'Loja', 'Vilcabamba', '06:25', wedDay);
    const s2 = calcFrequencyStats(records, 'Loja', 'Vilcabamba', '07:15', wedDay);

    const evalRes = evaluateComparison({
      stats1: s1,
      stats2: s2,
      dayName: 'Miércoles',
      segment,
      compareMode: 'frecuencia',
    });

    expect(evalRes.enoughDayData).toBe(false);
    expect(evalRes.enoughSegmentData).toBe(true);
    expect(evalRes.basis).toBe('SEGMENTO');
    expect(evalRes.winner).toBe('freq2');
    expect(evalRes.recommendation).toContain('$20.00');
    expect(evalRes.recommendation).not.toContain('S/');
  });

  it('4. Modo Turno VT Completo agrega todas las vueltas del día por VT normalizado (VT07 == VT7)', () => {
    const records: CompareDailyRecordInput[] = [
      makeRecord('2026-11-04', 'VT07', [
        { from: 'Loja', to: 'Vilcabamba', time: '06:25', efectivoReal: 40, cajaComunMonto: 10 },
        { from: 'Vilcabamba', to: 'Loja', time: '08:50', efectivoReal: 50, cajaComunMonto: 5 },
      ]),
      makeRecord('2026-11-11', 'VT7', [
        { from: 'Loja', to: 'Vilcabamba', time: '06:25', efectivoReal: 45, cajaComunMonto: 5 },
        { from: 'Vilcabamba', to: 'Loja', time: '08:50', efectivoReal: 55, cajaComunMonto: 5 },
      ]),
      makeRecord('2026-11-05', 'VT11', [
        { from: 'Loja', to: 'Vilcabamba', time: '07:30', efectivoReal: 30 },
        { from: 'Vilcabamba', to: 'Loja', time: '10:10', efectivoReal: 35 },
      ]),
    ];

    const wedDay = getDayOfWeek('2026-12-02');
    const vt7Stats = calcVTStats(records, 'VT7', wedDay);
    const vt11Stats = calcVTStats(records, 'VT11', wedDay);

    expect(vt7Stats.count).toBe(2);
    expect(vt7Stats.countByDay).toBe(2);
    expect(vt7Stats.medianEfectivo).toBe(107.5);
    expect(vt11Stats.count).toBe(1);
    expect(vt11Stats.medianEfectivo).toBe(65);
  });

  it('5. Top 3 Alternativas Recomendadas prioriza mismo sentido y ordena por mejor mediana', () => {
    const records: CompareDailyRecordInput[] = [
      makeRecord('2026-11-04', 'VT7', [
        { from: 'Loja', to: 'Vilcabamba', time: '06:25', efectivoReal: 30 },
        { from: 'Loja', to: 'Vilcabamba', time: '07:15', efectivoReal: 65 },
        { from: 'Loja', to: 'Vilcabamba', time: '07:45', efectivoReal: 55 },
        { from: 'Loja', to: 'Vilcabamba', time: '08:30', efectivoReal: 48 },
        { from: 'Vilcabamba', to: 'Loja', time: '08:50', efectivoReal: 90 },
      ]),
    ];

    const top3 = computeTopAlternatives({
      baseFreq: { from: 'Loja', to: 'Vilcabamba', time: '06:25' },
      records,
      scope: 'TRONCAL_VT',
      dayOfWeek: 3,
      limit: 3,
    });

    expect(top3.length).toBe(3);
    expect(top3.every((r) => r.from === 'Loja' && r.to === 'Vilcabamba')).toBe(true);
    expect(top3[0].time).toBe('07:15');
    expect(top3[0].deltaMedianVsBase).toBe(35);
    expect(top3[1].time).toBe('07:45');
    expect(top3[2].time).toBe('08:30');
  });

  it('6. Blindaje de arquitectura: cero S/, cero photoUrl, sin bug de 10 días y aislamiento multi-tenant preservado', () => {
    const uiSrc = readFileSync(
      join(ROOT_DIR, 'src/components/transport/CompareFrequenciesScreen.tsx'),
      'utf8'
    );
    const apiSrc = readFileSync(
      join(ROOT_DIR, 'src/app/api/reports/compare-frequencies/route.ts'),
      'utf8'
    );
    const engineSrc = readFileSync(
      join(ROOT_DIR, 'src/lib/compare-frequencies-engine.ts'),
      'utf8'
    );

    expect(uiSrc).not.toContain('S/');
    expect(apiSrc).not.toContain('S/');
    expect(engineSrc).not.toContain('S/');

    expect(uiSrc).not.toContain('/api/records?');
    expect(uiSrc).toContain("action: 'catalog'");
    expect(apiSrc).not.toContain('photoUrl');
    expect(apiSrc).toContain('select: {');
    expect(apiSrc).toContain('cleanBusNum');
    expect(apiSrc).toContain('effectiveSocioId');
  });
});
