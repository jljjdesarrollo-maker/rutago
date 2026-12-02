import { VT_DATA } from './seed-vts';
import { formatUSD, roundCurrency2 } from './monthly-audit-statement';

export const COMPARE_DAY_NAMES = [
  'Domingo',
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
] as const;

export type WeekSegment = 'LUN_JUE' | 'VIE_DOM';

export const WEEK_SEGMENT_LABELS: Record<WeekSegment, string> = {
  LUN_JUE: 'Entre semana (Lun–Jue)',
  VIE_DOM: 'Fin de semana (Vie–Dom)',
};

export type CatalogScope = 'TRONCAL_VT' | 'ALIMENTADOR_P' | 'TODOS';
export type CompareMode = 'frecuencia' | 'vt';
export type ComparisonBasis = 'DIA_EXACTO' | 'SEGMENTO' | 'GENERAL';

export interface CompareTripRecordInput {
  routeFrom: string | null | undefined;
  routeTo: string | null | undefined;
  time: string | null | undefined;
  efectivoReal?: number | null;
  cajaComunMonto?: number | null;
  tipo?: string | null;
}

export interface CompareDailyRecordInput {
  id?: string;
  date: string;
  vtCode?: string | null;
  trips: CompareTripRecordInput[];
}

export interface CatalogFrequencyItem {
  key: string;
  vtCode: string;
  vtTipo: 'TRONCAL_VT' | 'ALIMENTADOR_P';
  from: string;
  to: string;
  time: string;
  label: string;
  shortLabel: string;
  recordsCount: number;
  avgEfectivo: number;
  medianEfectivo: number;
}

export interface CatalogVTItem {
  vtCode: string;
  nombre: string;
  vtTipo: 'TRONCAL_VT' | 'ALIMENTADOR_P';
  frecuenciasCount: number;
  primeraHora: string;
  ultimaHora: string;
  label: string;
  recordsCount: number;
  avgEfectivo: number;
  medianEfectivo: number;
}

export interface MetricSummary {
  count: number;
  total: number;
  avg: number;
  median: number;
  min: number;
  max: number;
}

export interface RobustComparisonStats {
  count: number;
  countByDay: number;
  countBySegment: number;
  totalEfectivo: number;
  totalEfectivoByDay: number;
  totalEfectivoBySegment: number;
  avgEfectivo: number;
  avgEfectivoByDay: number;
  avgEfectivoBySegment: number;
  medianEfectivo: number;
  medianEfectivoByDay: number;
  medianEfectivoBySegment: number;
  minEfectivo: number;
  maxEfectivo: number;
  minEfectivoByDay: number;
  maxEfectivoByDay: number;
  minEfectivoBySegment: number;
  maxEfectivoBySegment: number;
}

export interface AlternativeRecommendation {
  key: string;
  vtCode: string;
  from: string;
  to: string;
  time: string;
  label: string;
  shortLabel: string;
  count: number;
  basisCount: number;
  basis: ComparisonBasis;
  avg: number;
  median: number;
  min: number;
  max: number;
  deltaMedianVsBase: number;
  deltaAvgVsBase: number;
  sameOrigin: boolean;
  sameDirection: boolean;
  withinWindow: boolean;
}

export function getDayOfWeek(dateStr: string): number {
  const safe = (dateStr || '').slice(0, 10);
  const d = new Date(`${safe}T12:00:00`);
  const day = d.getDay();
  return Number.isNaN(day) ? 0 : day;
}

export function getWeekSegment(dayOfWeek: number): WeekSegment {
  return dayOfWeek >= 1 && dayOfWeek <= 4 ? 'LUN_JUE' : 'VIE_DOM';
}

export function normalizeVtCode(vtCode?: string | null): string {
  const raw = (vtCode || '').trim().toUpperCase();
  if (!raw) return '';
  if (raw.startsWith('VT')) {
    const num = parseInt(raw.replace(/^VT0*/, ''), 10);
    return Number.isFinite(num) ? `VT${num}` : raw;
  }
  if (raw.startsWith('P')) {
    const num = parseInt(raw.replace(/^P0*/, ''), 10);
    return Number.isFinite(num) ? `P${num}` : raw;
  }
  return raw;
}

export function makeFrequencyKey(from: string, to: string, time: string): string {
  return `${(from || '').trim()}|${(to || '').trim()}|${(time || '').trim()}`;
}

function timeToMinutes(timeStr: string): number {
  const [hStr, mStr] = (timeStr || '').split(':');
  const h = parseInt(hStr || '0', 10);
  const m = parseInt(mStr || '0', 10);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  return h * 60 + m;
}

export function computeMedian(values: number[]): number {
  if (!values || values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return roundCurrency2(sorted[mid]);
  }
  return roundCurrency2((sorted[mid - 1] + sorted[mid]) / 2);
}

export function computeMetricSummary(values: number[]): MetricSummary {
  if (!values || values.length === 0) {
    return { count: 0, total: 0, avg: 0, median: 0, min: 0, max: 0 };
  }
  let total = 0;
  let min = values[0];
  let max = values[0];
  for (const v of values) {
    total += v;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const count = values.length;
  return {
    count,
    total: roundCurrency2(total),
    avg: roundCurrency2(total / count),
    median: computeMedian(values),
    min: roundCurrency2(min),
    max: roundCurrency2(max),
  };
}

function getTripProduction(trip: CompareTripRecordInput): number {
  return roundCurrency2((Number(trip.efectivoReal) || 0) + (Number(trip.cajaComunMonto) || 0));
}

function isRealizedTrip(trip: CompareTripRecordInput): boolean {
  return trip.tipo !== 'no_realizada';
}

function buildEmptyStats(): RobustComparisonStats {
  return {
    count: 0,
    countByDay: 0,
    countBySegment: 0,
    totalEfectivo: 0,
    totalEfectivoByDay: 0,
    totalEfectivoBySegment: 0,
    avgEfectivo: 0,
    avgEfectivoByDay: 0,
    avgEfectivoBySegment: 0,
    medianEfectivo: 0,
    medianEfectivoByDay: 0,
    medianEfectivoBySegment: 0,
    minEfectivo: 0,
    maxEfectivo: 0,
    minEfectivoByDay: 0,
    maxEfectivoByDay: 0,
    minEfectivoBySegment: 0,
    maxEfectivoBySegment: 0,
  };
}

function summarizeBuckets(
  allValues: number[],
  dayValues: number[],
  segmentValues: number[]
): RobustComparisonStats {
  const all = computeMetricSummary(allValues);
  const day = computeMetricSummary(dayValues);
  const seg = computeMetricSummary(segmentValues);
  return {
    count: all.count,
    countByDay: day.count,
    countBySegment: seg.count,
    totalEfectivo: all.total,
    totalEfectivoByDay: day.total,
    totalEfectivoBySegment: seg.total,
    avgEfectivo: all.avg,
    avgEfectivoByDay: day.avg,
    avgEfectivoBySegment: seg.avg,
    medianEfectivo: all.median,
    medianEfectivoByDay: day.median,
    medianEfectivoBySegment: seg.median,
    minEfectivo: all.min,
    maxEfectivo: all.max,
    minEfectivoByDay: day.min,
    maxEfectivoByDay: day.max,
    minEfectivoBySegment: seg.min,
    maxEfectivoBySegment: seg.max,
  };
}

export function calcFrequencyStats(
  records: CompareDailyRecordInput[],
  from: string,
  to: string,
  time: string,
  targetDayOfWeek: number
): RobustComparisonStats {
  if (!records || records.length === 0) return buildEmptyStats();
  const targetKey = makeFrequencyKey(from, to, time);
  const targetSegment = getWeekSegment(targetDayOfWeek);

  const allValues: number[] = [];
  const dayValues: number[] = [];
  const segmentValues: number[] = [];

  for (const record of records) {
    const matchingTrips = (record.trips || []).filter(
      (t) =>
        isRealizedTrip(t) &&
        makeFrequencyKey(t.routeFrom || '', t.routeTo || '', t.time || '') === targetKey
    );
    if (matchingTrips.length === 0) continue;

    const tripProduccion = roundCurrency2(
      matchingTrips.reduce((sum, t) => sum + getTripProduction(t), 0)
    );
    const recDay = getDayOfWeek(record.date);
    const recSeg = getWeekSegment(recDay);

    allValues.push(tripProduccion);
    if (recDay === targetDayOfWeek) {
      dayValues.push(tripProduccion);
    }
    if (recSeg === targetSegment) {
      segmentValues.push(tripProduccion);
    }
  }

  return summarizeBuckets(allValues, dayValues, segmentValues);
}

const VT_FREQ_KEY_MAP: Map<string, Set<string>> = new Map(
  VT_DATA.map((vt) => [
    normalizeVtCode(vt.codigo),
    new Set(vt.frecuencias.map((f) => makeFrequencyKey(f.routeFrom, f.routeTo, f.time))),
  ])
);

export function calcVTStats(
  records: CompareDailyRecordInput[],
  vtCode: string,
  targetDayOfWeek: number
): RobustComparisonStats {
  if (!records || records.length === 0) return buildEmptyStats();
  const targetVt = normalizeVtCode(vtCode);
  const vtKeys = VT_FREQ_KEY_MAP.get(targetVt) || new Set<string>();
  const targetSegment = getWeekSegment(targetDayOfWeek);

  const allValues: number[] = [];
  const dayValues: number[] = [];
  const segmentValues: number[] = [];

  for (const record of records) {
    const recVt = normalizeVtCode(record.vtCode);
    const realizedTrips = (record.trips || []).filter((t) => isRealizedTrip(t));
    if (realizedTrips.length === 0) continue;

    let vtTrips: CompareTripRecordInput[] = [];
    if (recVt && recVt === targetVt) {
      vtTrips = realizedTrips.filter((t) => t.tipo !== 'especial');
    } else if (!recVt && vtKeys.size > 0) {
      const matched = realizedTrips.filter((t) =>
        vtKeys.has(makeFrequencyKey(t.routeFrom || '', t.routeTo || '', t.time || ''))
      );
      if (matched.length >= 2) {
        vtTrips = matched;
      }
    }

    if (vtTrips.length === 0) continue;

    const dayProduccion = roundCurrency2(
      vtTrips.reduce((sum, t) => sum + getTripProduction(t), 0)
    );
    const recDay = getDayOfWeek(record.date);
    const recSeg = getWeekSegment(recDay);

    allValues.push(dayProduccion);
    if (recDay === targetDayOfWeek) {
      dayValues.push(dayProduccion);
    }
    if (recSeg === targetSegment) {
      segmentValues.push(dayProduccion);
    }
  }

  return summarizeBuckets(allValues, dayValues, segmentValues);
}

export function buildOfficialFrequencyCatalog(
  records: CompareDailyRecordInput[] = [],
  scope: CatalogScope = 'TODOS'
): CatalogFrequencyItem[] {
  const valuesByKey = new Map<string, number[]>();

  for (const record of records) {
    const perDayKeySum = new Map<string, number>();
    for (const t of record.trips || []) {
      if (!isRealizedTrip(t)) continue;
      if (!t.time || !t.routeFrom || !t.routeTo) continue;
      const key = makeFrequencyKey(t.routeFrom, t.routeTo, t.time);
      perDayKeySum.set(key, roundCurrency2((perDayKeySum.get(key) || 0) + getTripProduction(t)));
    }
    for (const [k, val] of perDayKeySum.entries()) {
      const arr = valuesByKey.get(k);
      if (arr) {
        arr.push(val);
      } else {
        valuesByKey.set(k, [val]);
      }
    }
  }

  const items: CatalogFrequencyItem[] = [];
  for (const vt of VT_DATA) {
    const vtTipo: 'TRONCAL_VT' | 'ALIMENTADOR_P' = vt.codigo.startsWith('P')
      ? 'ALIMENTADOR_P'
      : 'TRONCAL_VT';
    if (scope !== 'TODOS' && vtTipo !== scope) continue;

    for (const f of vt.frecuencias) {
      const key = makeFrequencyKey(f.routeFrom, f.routeTo, f.time);
      const vals = valuesByKey.get(key) || [];
      const summary = computeMetricSummary(vals);
      items.push({
        key,
        vtCode: vt.codigo,
        vtTipo,
        from: f.routeFrom,
        to: f.routeTo,
        time: f.time,
        label: `[${vt.codigo}] ${f.time} ${f.routeFrom} → ${f.routeTo}`,
        shortLabel: `${f.time} ${f.routeFrom} → ${f.routeTo}`,
        recordsCount: summary.count,
        avgEfectivo: summary.avg,
        medianEfectivo: summary.median,
      });
    }
  }

  return items.sort((a, b) => {
    const timeCmp = a.time.localeCompare(b.time);
    if (timeCmp !== 0) return timeCmp;
    return a.label.localeCompare(b.label);
  });
}

export function buildOfficialVTCatalog(
  records: CompareDailyRecordInput[] = [],
  scope: CatalogScope = 'TODOS'
): CatalogVTItem[] {
  const items: CatalogVTItem[] = [];
  for (const vt of VT_DATA) {
    const vtTipo: 'TRONCAL_VT' | 'ALIMENTADOR_P' = vt.codigo.startsWith('P')
      ? 'ALIMENTADOR_P'
      : 'TRONCAL_VT';
    if (scope !== 'TODOS' && vtTipo !== scope) continue;

    const stats = calcVTStats(records, vt.codigo, 1);
    const primeraHora = vt.frecuencias[0]?.time || '--:--';
    const ultimaHora = vt.frecuencias[vt.frecuencias.length - 1]?.time || '--:--';

    items.push({
      vtCode: vt.codigo,
      nombre: vt.nombre,
      vtTipo,
      frecuenciasCount: vt.frecuencias.length,
      primeraHora,
      ultimaHora,
      label: `${vt.codigo} • ${vt.frecuencias.length} vueltas (${primeraHora}–${ultimaHora})`,
      recordsCount: stats.count,
      avgEfectivo: stats.avgEfectivo,
      medianEfectivo: stats.medianEfectivo,
    });
  }
  return items;
}

export function evaluateComparison(params: {
  stats1: RobustComparisonStats;
  stats2: RobustComparisonStats;
  dayName: string;
  segment: WeekSegment;
  compareMode: CompareMode;
}): {
  basis: ComparisonBasis;
  enoughDayData: boolean;
  enoughSegmentData: boolean;
  winner: 'freq1' | 'freq2' | 'tie';
  recommendation: string;
  deltaMedian: number;
  deltaAvg: number;
} {
  const { stats1, stats2, dayName, segment, compareMode } = params;
  const noun = compareMode === 'vt' ? 'turno VT' : 'frecuencia';
  const nounAlt = compareMode === 'vt' ? 'el turno VT comparado' : 'la frecuencia ofrecida';

  const enoughDayData = stats1.countByDay >= 5 && stats2.countByDay >= 5;
  const enoughSegmentData = !enoughDayData && stats1.countBySegment >= 3 && stats2.countBySegment >= 3;

  let basis: ComparisonBasis = 'GENERAL';
  let m1 = stats1.medianEfectivo;
  let m2 = stats2.medianEfectivo;
  let a1 = stats1.avgEfectivo;
  let a2 = stats2.avgEfectivo;
  let c1 = stats1.count;
  let c2 = stats2.count;

  if (enoughDayData) {
    basis = 'DIA_EXACTO';
    m1 = stats1.medianEfectivoByDay;
    m2 = stats2.medianEfectivoByDay;
    a1 = stats1.avgEfectivoByDay;
    a2 = stats2.avgEfectivoByDay;
    c1 = stats1.countByDay;
    c2 = stats2.countByDay;
  } else if (enoughSegmentData) {
    basis = 'SEGMENTO';
    m1 = stats1.medianEfectivoBySegment;
    m2 = stats2.medianEfectivoBySegment;
    a1 = stats1.avgEfectivoBySegment;
    a2 = stats2.avgEfectivoBySegment;
    c1 = stats1.countBySegment;
    c2 = stats2.countBySegment;
  }

  const deltaMedian = roundCurrency2(m1 - m2);
  const deltaAvg = roundCurrency2(a1 - a2);

  if (c1 === 0 && c2 === 0) {
    return {
      basis,
      enoughDayData,
      enoughSegmentData,
      winner: 'tie',
      recommendation: `No hay registros históricos suficientes en el período para comparar ambos ${compareMode === 'vt' ? 'turnos' : 'horarios'}.`,
      deltaMedian: 0,
      deltaAvg: 0,
    };
  }

  if (c1 === 0 || c2 === 0) {
    const missingLabel = c1 === 0 ? `tu ${noun}` : nounAlt;
    return {
      basis,
      enoughDayData,
      enoughSegmentData,
      winner: 'tie',
      recommendation: `Faltan registros históricos para ${missingLabel} en esta unidad dentro del período seleccionado.`,
      deltaMedian,
      deltaAvg,
    };
  }

  const primaryDiff = Math.abs(deltaMedian) >= 0.5 ? deltaMedian : deltaAvg;
  let winner: 'freq1' | 'freq2' | 'tie' = 'tie';
  if (primaryDiff > 0.5) winner = 'freq1';
  else if (primaryDiff < -0.5) winner = 'freq2';

  const absDiffStr = formatUSD(Math.abs(Math.abs(deltaMedian) >= 0.5 ? deltaMedian : deltaAvg));
  const segLabel = WEEK_SEGMENT_LABELS[segment];

  let prefix = '';
  if (basis === 'DIA_EXACTO') {
    prefix = `Basado en ${c1} vs ${c2} registros de ${dayName}`;
  } else if (basis === 'SEGMENTO') {
    prefix = `Pocos registros el ${dayName} (< 5). Usando bloque ${segLabel} (${c1} vs ${c2} reg.)`;
  } else {
    prefix = `Usando historial general del período (${c1} vs ${c2} reg.)`;
  }

  let recommendation = '';
  if (winner === 'freq1') {
    recommendation = `${prefix}: tu ${noun} rinde ${absDiffStr} más en mediana (${formatUSD(m1)} vs ${formatUSD(m2)}; prom. ${formatUSD(a1)} vs ${formatUSD(a2)}). Conviene mantener.`;
  } else if (winner === 'freq2') {
    recommendation = `${prefix}: ${nounAlt} rinde ${absDiffStr} más en mediana (${formatUSD(m2)} vs ${formatUSD(m1)}; prom. ${formatUSD(a2)} vs ${formatUSD(a1)}). CONVIENE cambiar.`;
  } else {
    recommendation = `${prefix}: rendimiento equivalente (mediana ${formatUSD(m1)} vs ${formatUSD(m2)}).`;
  }

  return {
    basis,
    enoughDayData,
    enoughSegmentData,
    winner,
    recommendation,
    deltaMedian,
    deltaAvg,
  };
}

export function computeTopAlternatives(params: {
  baseFreq: { from: string; to: string; time: string };
  records: CompareDailyRecordInput[];
  scope: CatalogScope;
  dayOfWeek: number;
  limit?: number;
  windowMinutes?: number;
}): AlternativeRecommendation[] {
  const {
    baseFreq,
    records,
    scope,
    dayOfWeek,
    limit = 3,
    windowMinutes = 120,
  } = params;

  const baseKey = makeFrequencyKey(baseFreq.from, baseFreq.to, baseFreq.time);
  const baseStats = calcFrequencyStats(records, baseFreq.from, baseFreq.to, baseFreq.time, dayOfWeek);
  const baseMin = timeToMinutes(baseFreq.time);
  const catalog = buildOfficialFrequencyCatalog(records, scope);

  const baseMetricMedian =
    baseStats.countByDay >= 3
      ? baseStats.medianEfectivoByDay
      : baseStats.countBySegment >= 3
      ? baseStats.medianEfectivoBySegment
      : baseStats.medianEfectivo;

  const baseMetricAvg =
    baseStats.countByDay >= 3
      ? baseStats.avgEfectivoByDay
      : baseStats.countBySegment >= 3
      ? baseStats.avgEfectivoBySegment
      : baseStats.avgEfectivo;

  const candidates: AlternativeRecommendation[] = [];

  for (const item of catalog) {
    if (item.key === baseKey) continue;
    const stats = calcFrequencyStats(records, item.from, item.to, item.time, dayOfWeek);
    if (stats.count === 0) continue;

    let basis: ComparisonBasis = 'GENERAL';
    let basisCount = stats.count;
    let median = stats.medianEfectivo;
    let avg = stats.avgEfectivo;
    let min = stats.minEfectivo;
    let max = stats.maxEfectivo;

    if (stats.countByDay >= 3) {
      basis = 'DIA_EXACTO';
      basisCount = stats.countByDay;
      median = stats.medianEfectivoByDay;
      avg = stats.avgEfectivoByDay;
      min = stats.minEfectivoByDay;
      max = stats.maxEfectivoByDay;
    } else if (stats.countBySegment >= 3) {
      basis = 'SEGMENTO';
      basisCount = stats.countBySegment;
      median = stats.medianEfectivoBySegment;
      avg = stats.avgEfectivoBySegment;
      min = stats.minEfectivoBySegment;
      max = stats.maxEfectivoBySegment;
    }

    const sameOrigin = item.from.toLowerCase() === baseFreq.from.toLowerCase();
    const sameDirection = sameOrigin && item.to.toLowerCase() === baseFreq.to.toLowerCase();
    const diffMinutes = Math.abs(timeToMinutes(item.time) - baseMin);
    const withinWindow = diffMinutes <= windowMinutes;

    candidates.push({
      key: item.key,
      vtCode: item.vtCode,
      from: item.from,
      to: item.to,
      time: item.time,
      label: item.label,
      shortLabel: item.shortLabel,
      count: stats.count,
      basisCount,
      basis,
      avg,
      median,
      min,
      max,
      deltaMedianVsBase: roundCurrency2(median - baseMetricMedian),
      deltaAvgVsBase: roundCurrency2(avg - baseMetricAvg),
      sameOrigin,
      sameDirection,
      withinWindow,
    });
  }

  const sameDir = candidates.filter((c) => c.sameDirection);
  const pool =
    sameDir.length >= limit
      ? sameDir
      : candidates.filter((c) => c.sameOrigin).length >= limit
      ? candidates.filter((c) => c.sameOrigin)
      : candidates;

  return pool
    .sort((a, b) => {
      if (b.median !== a.median) return b.median - a.median;
      if (b.avg !== a.avg) return b.avg - a.avg;
      return b.count - a.count;
    })
    .slice(0, limit);
}
