import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import {
  COMPARE_DAY_NAMES,
  WEEK_SEGMENT_LABELS,
  buildOfficialFrequencyCatalog,
  buildOfficialVTCatalog,
  calcFrequencyStats,
  calcVTStats,
  computeTopAlternatives,
  evaluateComparison,
  getDayOfWeek,
  getWeekSegment,
  makeFrequencyKey,
  normalizeVtCode,
  type CatalogScope,
  type CompareDailyRecordInput,
  type CompareMode,
} from '@/lib/compare-frequencies-engine';

function parseMonths(raw: string | null): number {
  const n = parseInt(raw || '6', 10);
  if (!Number.isFinite(n) || n < 1) return 6;
  return Math.min(n, 24);
}

function parseScope(raw: string | null): CatalogScope | null {
  if (raw === 'TRONCAL_VT' || raw === 'ALIMENTADOR_P' || raw === 'TODOS') {
    return raw;
  }
  return null;
}

async function resolveTenantContext(busId: string, socioId: string) {
  let effectiveSocioId = socioId;
  let busTipoOperacion: string | null = null;

  const cleanBusNum =
    busId && busId !== 'TODOS'
      ? busId.replace(/^BUS-/i, '').replace(/\D/g, '').padStart(2, '0')
      : '';

  if (busId && busId !== 'TODOS') {
    try {
      const busFound = await db.bus.findFirst({
        where: {
          OR: [
            { id: busId },
            { numeroDisco: cleanBusNum },
            { numeroDisco: busId },
          ],
        },
        select: { socioId: true, tipoOperacion: true },
      });
      if (busFound) {
        if ((!effectiveSocioId || effectiveSocioId === 'TODOS') && busFound.socioId) {
          effectiveSocioId = busFound.socioId;
        }
        if (busFound.tipoOperacion) {
          busTipoOperacion = busFound.tipoOperacion;
        }
      }
    } catch {
      /* ignore */
    }
  }

  return { effectiveSocioId, cleanBusNum, busTipoOperacion };
}

async function fetchTenantRecords(params: {
  startDateStr: string;
  busId: string;
  socioId: string;
}): Promise<{
  records: CompareDailyRecordInput[];
  busTipoOperacion: string | null;
}> {
  const { startDateStr, busId, socioId } = params;
  const { effectiveSocioId, cleanBusNum, busTipoOperacion } = await resolveTenantContext(
    busId,
    socioId
  );

  const where: Record<string, unknown> = {
    date: { gte: startDateStr },
  };

  const orFilters: Array<Record<string, unknown>> = [];

  if (cleanBusNum) {
    const busConductorTags = [
      `BUS-${cleanBusNum}`,
      `Bus ${cleanBusNum}`,
      cleanBusNum,
      String(parseInt(cleanBusNum, 10)),
    ];
    orFilters.push({ conductor: { in: busConductorTags } });
    orFilters.push({ conductor: { startsWith: `BUS-${cleanBusNum}` } });
  }

  // Solo incluir filtro por nombres de tripulación del socio si NO se está consultando otra unidad distinta a la 01
  if (effectiveSocioId && effectiveSocioId !== 'TODOS' && (!cleanBusNum || cleanBusNum === '01')) {
    const socioPersonas = await db.persona.findMany({
      where: { socioId: effectiveSocioId },
      select: { nombre: true },
    });
    const crewNames = socioPersonas.map((p) => p.nombre).filter(Boolean);
    if (crewNames.length > 0) {
      orFilters.push({
        AND: [
          { OR: [{ ayudanteNombre: { in: crewNames } }, { conductor: { in: crewNames } }] },
          { NOT: { conductor: { startsWith: 'BUS-' } } },
        ],
      });
    }
  }

  if (orFilters.length > 0) {
    where.OR = orFilters;
  } else if (
    (effectiveSocioId && effectiveSocioId !== 'TODOS') ||
    (busId && busId !== 'TODOS' && cleanBusNum !== '01')
  ) {
    where.id = 'NO_RECORDS_YET';
  }

  // Consulta ligera estricta: proyecta únicamente campos escalares y campos necesarios de trips
  const records = await db.dailyRecord.findMany({
    where,
    orderBy: { date: 'desc' },
    select: {
      id: true,
      date: true,
      vtCode: true,
      trips: {
        orderBy: { order: 'asc' },
        select: {
          routeFrom: true,
          routeTo: true,
          time: true,
          efectivoReal: true,
          cajaComunMonto: true,
          tipo: true,
        },
      },
    },
  });

  return { records, busTipoOperacion };
}

export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const action = url.searchParams.get('action') || 'compare';
    const dateStr = url.searchParams.get('date') || new Date().toISOString().split('T')[0];
    const busId = url.searchParams.get('busId') || '';
    const socioId = url.searchParams.get('socioId') || '';
    const monthsBack = parseMonths(url.searchParams.get('months'));
    const requestedScope = parseScope(url.searchParams.get('scope'));

    const startDate = new Date();
    startDate.setMonth(startDate.getMonth() - monthsBack);
    startDate.setDate(1);
    const startDateStr = startDate.toISOString().split('T')[0];

    const { records, busTipoOperacion } = await fetchTenantRecords({
      startDateStr,
      busId,
      socioId,
    });

    const defaultScope: CatalogScope =
      !busId || busId === 'TODOS'
        ? 'TODOS'
        : busTipoOperacion === 'ALIMENTADOR_P'
        ? 'ALIMENTADOR_P'
        : 'TRONCAL_VT';

    const effectiveScope: CatalogScope = requestedScope || defaultScope;

    if (action === 'catalog') {
      const frequencies = buildOfficialFrequencyCatalog(records, effectiveScope);
      const vts = buildOfficialVTCatalog(records, effectiveScope);

      return NextResponse.json({
        scope: effectiveScope,
        defaultScope,
        months: monthsBack,
        analyzedPeriod: { from: startDateStr, to: dateStr, months: monthsBack },
        totalRecordsAnalyzed: records.length,
        totalFrequencies: frequencies.length,
        totalVTs: vts.length,
        frequencies,
        vts,
      });
    }

    const dayOfWeek = getDayOfWeek(dateStr);
    const dayName = COMPARE_DAY_NAMES[dayOfWeek];
    const segment = getWeekSegment(dayOfWeek);
    const segmentLabel = WEEK_SEGMENT_LABELS[segment];

    if (action === 'recommendations') {
      const baseFrom = url.searchParams.get('from');
      const baseTo = url.searchParams.get('to');
      const baseTime = url.searchParams.get('time');
      if (!baseFrom || !baseTo || !baseTime) {
        return NextResponse.json({ error: 'Faltan parametros de frecuencia base' }, { status: 400 });
      }
      const recommendations = computeTopAlternatives({
        baseFreq: { from: baseFrom, to: baseTo, time: baseTime },
        records,
        scope: effectiveScope,
        dayOfWeek,
        limit: 3,
      });
      return NextResponse.json({
        date: dateStr,
        dayOfWeek,
        dayName,
        segment,
        segmentLabel,
        scope: effectiveScope,
        months: monthsBack,
        recommendations,
      });
    }

    const compareMode: CompareMode = url.searchParams.get('compareMode') === 'vt' ? 'vt' : 'frecuencia';

    if (compareMode === 'vt') {
      const vt1Raw = url.searchParams.get('vt1') || '';
      const vt2Raw = url.searchParams.get('vt2') || '';
      const vt1 = normalizeVtCode(vt1Raw);
      const vt2 = normalizeVtCode(vt2Raw);

      if (!vt1 || !vt2) {
        return NextResponse.json({ error: 'Faltan parametros de Turno VT' }, { status: 400 });
      }
      if (vt1 === vt2) {
        return NextResponse.json(
          { error: 'Selecciona dos turnos VT distintos para comparar' },
          { status: 400 }
        );
      }

      const vtCatalog = buildOfficialVTCatalog(records, 'TODOS');
      const vt1Info = vtCatalog.find((v) => normalizeVtCode(v.vtCode) === vt1);
      const vt2Info = vtCatalog.find((v) => normalizeVtCode(v.vtCode) === vt2);

      const stats1 = calcVTStats(records, vt1, dayOfWeek);
      const stats2 = calcVTStats(records, vt2, dayOfWeek);

      const evaluation = evaluateComparison({
        stats1,
        stats2,
        dayName,
        segment,
        compareMode: 'vt',
      });

      return NextResponse.json({
        compareMode: 'vt',
        date: dateStr,
        analyzedPeriod: { from: startDateStr, to: dateStr, months: monthsBack },
        dayOfWeek,
        dayName,
        segment,
        segmentLabel,
        freq1: {
          from: vt1,
          to: vt1,
          time: vt1Info?.primeraHora || '',
          vtCode: vt1,
          label: vt1Info?.label || vt1,
        },
        freq2: {
          from: vt2,
          to: vt2,
          time: vt2Info?.primeraHora || '',
          vtCode: vt2,
          label: vt2Info?.label || vt2,
        },
        stats1,
        stats2,
        ...evaluation,
        recommendations: [],
      });
    }

    const freq1From = url.searchParams.get('freq1From');
    const freq1To = url.searchParams.get('freq1To');
    const freq1Time = url.searchParams.get('freq1Time');
    const freq2From = url.searchParams.get('freq2From');
    const freq2To = url.searchParams.get('freq2To');
    const freq2Time = url.searchParams.get('freq2Time');

    if (!freq1From || !freq1To || !freq1Time || !freq2From || !freq2To || !freq2Time) {
      return NextResponse.json({ error: 'Faltan parametros de frecuencia' }, { status: 400 });
    }

    if (
      makeFrequencyKey(freq1From, freq1To, freq1Time) ===
      makeFrequencyKey(freq2From, freq2To, freq2Time)
    ) {
      return NextResponse.json(
        { error: 'Selecciona dos frecuencias distintas para comparar' },
        { status: 400 }
      );
    }

    const stats1 = calcFrequencyStats(records, freq1From, freq1To, freq1Time, dayOfWeek);
    const stats2 = calcFrequencyStats(records, freq2From, freq2To, freq2Time, dayOfWeek);

    const evaluation = evaluateComparison({
      stats1,
      stats2,
      dayName,
      segment,
      compareMode: 'frecuencia',
    });

    const recommendations = computeTopAlternatives({
      baseFreq: { from: freq1From, to: freq1To, time: freq1Time },
      records,
      scope: effectiveScope,
      dayOfWeek,
      limit: 3,
    });

    return NextResponse.json({
      compareMode: 'frecuencia',
      date: dateStr,
      analyzedPeriod: { from: startDateStr, to: dateStr, months: monthsBack },
      dayOfWeek,
      dayName,
      segment,
      segmentLabel,
      freq1: {
        from: freq1From,
        to: freq1To,
        time: freq1Time,
        label: `${freq1Time} ${freq1From} → ${freq1To}`,
      },
      freq2: {
        from: freq2From,
        to: freq2To,
        time: freq2Time,
        label: `${freq2Time} ${freq2From} → ${freq2To}`,
      },
      stats1,
      stats2,
      ...evaluation,
      recommendations,
    });
  } catch (error) {
    console.error('Error comparing frequencies:', error);
    return NextResponse.json({ error: 'Error al comparar frecuencias' }, { status: 500 });
  }
}
