'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  Calendar,
  Loader2,
  TrendingUp,
  TrendingDown,
  Minus,
  AlertTriangle,
  Bus as BusIcon,
  Sparkles,
  Layers,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent } from '@/components/ui/card';
import { type UserSession } from '@/components/transport/types';
import { getAllBuses, getActiveBusId, type BusItem } from '@/lib/fleet-storage';
import { formatUSD } from '@/lib/monthly-audit-statement';
import {
  COMPARE_DAY_NAMES,
  WEEK_SEGMENT_LABELS,
  buildOfficialFrequencyCatalog,
  buildOfficialVTCatalog,
  getWeekSegment,
  type AlternativeRecommendation,
  type CatalogFrequencyItem,
  type CatalogScope,
  type CatalogVTItem,
  type CompareMode,
  type ComparisonBasis,
  type RobustComparisonStats,
  type WeekSegment,
} from '@/lib/compare-frequencies-engine';

interface CompareResult {
  compareMode: CompareMode;
  date: string;
  dayOfWeek: number;
  dayName: string;
  segment: WeekSegment;
  segmentLabel: string;
  basis: ComparisonBasis;
  freq1: { from: string; to: string; time: string; vtCode?: string; label: string };
  freq2: { from: string; to: string; time: string; vtCode?: string; label: string };
  stats1: RobustComparisonStats;
  stats2: RobustComparisonStats;
  enoughDayData: boolean;
  enoughSegmentData: boolean;
  recommendation: string;
  winner: 'freq1' | 'freq2' | 'tie';
  recommendations?: AlternativeRecommendation[];
}

interface CompareFrequenciesScreenProps {
  onBack: () => void;
  currentUser?: UserSession | null;
  activeBusId?: string;
}

const MONTH_OPTIONS = [
  { value: 3, label: '3M' },
  { value: 6, label: '6M' },
  { value: 12, label: '12M' },
] as const;

export function CompareFrequenciesScreen({
  onBack,
  currentUser,
  activeBusId: propActiveBusId,
}: CompareFrequenciesScreenProps) {
  const today = new Date().toISOString().split('T')[0];
  const [date, setDate] = useState(today);
  const [months, setMonths] = useState<number>(6);
  const [compareMode, setCompareMode] = useState<CompareMode>('frecuencia');
  const [includeAlimentadores, setIncludeAlimentadores] = useState<boolean>(false);

  const [freq1, setFreq1] = useState('');
  const [freq2, setFreq2] = useState('');
  const [vt1, setVt1] = useState('');
  const [vt2, setVt2] = useState('');

  const [catalogLoading, setCatalogLoading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<CompareResult | null>(null);
  const [recommendations, setRecommendations] = useState<AlternativeRecommendation[]>([]);
  const [recsLoading, setRecsLoading] = useState(false);

  const isSuperAdmin =
    currentUser?.rol === 'ADMIN' ||
    currentUser?.rol === 'SUPERADMIN_SAAS' ||
    currentUser?.subRol === 'SUPERADMIN_SAAS';
  const isSocio =
    !isSuperAdmin && (currentUser?.rol === 'SOCIO' || currentUser?.subRol === 'SOCIO');

  const [availableBuses, setAvailableBuses] = useState<BusItem[]>(() => getAllBuses());
  const [selectedBusId, setSelectedBusId] = useState<string>(() => {
    if (isSuperAdmin) return 'TODOS';
    if (currentUser?.busId) return currentUser.busId;
    if (propActiveBusId) return propActiveBusId;
    return getActiveBusId() || 'BUS-01';
  });

  const activeBusMeta = useMemo(() => {
    if (selectedBusId === 'TODOS') return null;
    return availableBuses.find((b) => b.id === selectedBusId) || null;
  }, [availableBuses, selectedBusId]);

  const effectiveScope: CatalogScope = useMemo(() => {
    if (selectedBusId === 'TODOS' || includeAlimentadores) return 'TODOS';
    if (activeBusMeta?.tipoOperacion === 'ALIMENTADOR_P') return 'ALIMENTADOR_P';
    return 'TRONCAL_VT';
  }, [selectedBusId, includeAlimentadores, activeBusMeta]);

  const [frecuencias, setFrecuencias] = useState<CatalogFrequencyItem[]>(() =>
    buildOfficialFrequencyCatalog([], 'TRONCAL_VT')
  );
  const [vtList, setVtList] = useState<CatalogVTItem[]>(() =>
    buildOfficialVTCatalog([], 'TRONCAL_VT')
  );

  const effectiveSocioId = useMemo(() => {
    if (isSocio) return currentUser?.socioId || currentUser?.id || '';
    if (isSuperAdmin && selectedBusId !== 'TODOS') {
      return activeBusMeta?.socioId || '';
    }
    return '';
  }, [isSocio, currentUser?.socioId, currentUser?.id, isSuperAdmin, selectedBusId, activeBusMeta]);

  useEffect(() => {
    fetch('/api/buses')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const list = d?.data || d;
        if (Array.isArray(list) && list.length > 0) {
          setAvailableBuses(list);
        }
      })
      .catch(() => {});
  }, []);

  const dayOfWeek = useMemo(() => {
    const d = new Date(`${date}T12:00:00`);
    return Number.isNaN(d.getDay()) ? 0 : d.getDay();
  }, [date]);

  const dayName = COMPARE_DAY_NAMES[dayOfWeek];
  const segment = getWeekSegment(dayOfWeek);
  const segmentLabel = WEEK_SEGMENT_LABELS[segment];

  // Cargar catálogo oficial completo (96 Troncales / 114 Totales) + conteos históricos de la unidad
  useEffect(() => {
    let cancelled = false;
    setCatalogLoading(true);

    const params = new URLSearchParams({
      action: 'catalog',
      months: String(months),
      scope: effectiveScope,
      date,
    });
    if (selectedBusId && selectedBusId !== 'TODOS') params.set('busId', selectedBusId);
    if (effectiveSocioId && effectiveSocioId !== 'TODOS') params.set('socioId', effectiveSocioId);

    fetch(`/api/reports/compare-frequencies?${params.toString()}`)
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        if (Array.isArray(data?.frequencies) && data.frequencies.length > 0) {
          setFrecuencias(data.frequencies);
        } else {
          setFrecuencias(buildOfficialFrequencyCatalog([], effectiveScope));
        }
        if (Array.isArray(data?.vts) && data.vts.length > 0) {
          setVtList(data.vts);
        } else {
          setVtList(buildOfficialVTCatalog([], effectiveScope));
        }
      })
      .catch(() => {
        if (cancelled) return;
        setFrecuencias(buildOfficialFrequencyCatalog([], effectiveScope));
        setVtList(buildOfficialVTCatalog([], effectiveScope));
      })
      .finally(() => {
        if (!cancelled) setCatalogLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedBusId, effectiveSocioId, months, effectiveScope, date]);

  useEffect(() => {
    setResult(null);
  }, [selectedBusId, months, compareMode, date]);

  // Cargar Top 3 recomendaciones al seleccionar Tu frecuencia + fecha
  useEffect(() => {
    if (compareMode !== 'frecuencia' || !freq1) {
      setRecommendations([]);
      return;
    }
    const f1 = frecuencias.find((f) => f.key === freq1);
    if (!f1) {
      setRecommendations([]);
      return;
    }

    let cancelled = false;
    setRecsLoading(true);
    const params = new URLSearchParams({
      action: 'recommendations',
      date,
      months: String(months),
      scope: effectiveScope,
      from: f1.from,
      to: f1.to,
      time: f1.time,
    });
    if (selectedBusId && selectedBusId !== 'TODOS') params.set('busId', selectedBusId);
    if (effectiveSocioId && effectiveSocioId !== 'TODOS') params.set('socioId', effectiveSocioId);

    fetch(`/api/reports/compare-frequencies?${params.toString()}`)
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        if (Array.isArray(data?.recommendations)) {
          setRecommendations(data.recommendations);
        } else {
          setRecommendations([]);
        }
      })
      .catch(() => {
        if (!cancelled) setRecommendations([]);
      })
      .finally(() => {
        if (!cancelled) setRecsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [compareMode, freq1, frecuencias, date, months, effectiveScope, selectedBusId, effectiveSocioId]);

  const runCompare = useCallback(
    async (overrideFreq2Key?: string) => {
      const targetFreq2 = overrideFreq2Key ?? freq2;
      if (compareMode === 'frecuencia') {
        if (!freq1 || !targetFreq2 || freq1 === targetFreq2) return;
      } else {
        if (!vt1 || !vt2 || vt1 === vt2) return;
      }

      setLoading(true);
      setResult(null);
      try {
        const params = new URLSearchParams({
          date,
          months: String(months),
          scope: effectiveScope,
          compareMode,
        });

        if (compareMode === 'vt') {
          params.set('vt1', vt1);
          params.set('vt2', vt2);
        } else {
          const f1 = frecuencias.find((f) => f.key === freq1);
          const f2 = frecuencias.find((f) => f.key === targetFreq2);
          if (!f1 || !f2) return;
          params.set('freq1From', f1.from);
          params.set('freq1To', f1.to);
          params.set('freq1Time', f1.time);
          params.set('freq2From', f2.from);
          params.set('freq2To', f2.to);
          params.set('freq2Time', f2.time);
        }

        if (selectedBusId && selectedBusId !== 'TODOS') {
          params.set('busId', selectedBusId);
        }
        if (effectiveSocioId && effectiveSocioId !== 'TODOS') {
          params.set('socioId', effectiveSocioId);
        }

        const res = await fetch(`/api/reports/compare-frequencies?${params.toString()}`);
        const data = await res.json();
        if (res.ok && data?.stats1 && data?.stats2) {
          setResult(data);
          if (Array.isArray(data.recommendations) && data.recommendations.length > 0) {
            setRecommendations(data.recommendations);
          }
        } else {
          setResult(null);
        }
      } catch {
        setResult(null);
      } finally {
        setLoading(false);
      }
    },
    [
      compareMode,
      freq1,
      freq2,
      vt1,
      vt2,
      date,
      months,
      effectiveScope,
      frecuencias,
      selectedBusId,
      effectiveSocioId,
    ]
  );

  const isSameSelection =
    compareMode === 'frecuencia'
      ? Boolean(freq1 && freq2 && freq1 === freq2)
      : Boolean(vt1 && vt2 && vt1 === vt2);

  const canCompare =
    compareMode === 'frecuencia'
      ? Boolean(freq1 && freq2 && freq1 !== freq2 && !loading)
      : Boolean(vt1 && vt2 && vt1 !== vt2 && !loading);

  return (
    <div className="flex flex-col min-h-[100dvh] bg-[#FAFAFA]">
      <header className="sticky top-0 z-10 bg-white border-b border-[#D6D6D6] px-4 py-3 flex items-center gap-3">
        <Button variant="ghost" size="icon" onClick={onBack} className="rounded-xl text-[#3A3A3A]">
          <ArrowLeft className="w-5 h-5" />
        </Button>
        <div className="flex-1">
          <h1 className="text-lg font-semibold text-[#3A3A3A]">Comparar Frecuencias</h1>
          <p className="text-xs text-[#3A3A3A]/60">
            Catálogo oficial ({frecuencias.length} frecuencias • {vtList.length} turnos VT)
          </p>
        </div>
        <div className="w-9 h-9 rounded-xl bg-[#912D26]/10 flex items-center justify-center">
          <ArrowLeftRight className="w-5 h-5 text-[#912D26]" />
        </div>
      </header>

      <main className="flex-1 overflow-y-auto pb-8 px-4 py-4 space-y-4">
        {/* Selector de Unidad / Filtro Multi-Tenant */}
        <div className="bg-white p-3 rounded-2xl border border-[#D6D6D6] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-[#912D26]/10 flex items-center justify-center text-[#912D26]">
              <BusIcon className="w-4 h-4" />
            </div>
            <div>
              <p className="text-[10px] font-bold text-[#3A3A3A]/40 uppercase tracking-wider">
                Unidad en Comparativa
              </p>
              <p className="text-xs font-semibold text-[#3A3A3A]">
                {isSuperAdmin
                  ? selectedBusId === 'TODOS'
                    ? 'Toda la Cooperativa (Consolidado)'
                    : `Bus ${activeBusMeta?.numeroDisco || selectedBusId}`
                  : `Bus ${activeBusMeta?.numeroDisco || (selectedBusId ? selectedBusId.replace(/^BUS-/i, '') : '') || currentUser?.busNumero || '01'} • ${currentUser?.nombre || 'Socio Propietario'}`}
              </p>
            </div>
          </div>
          {isSuperAdmin ? (
            <select
              value={selectedBusId}
              onChange={(e) => setSelectedBusId(e.target.value)}
              className="w-full sm:w-auto h-9 text-xs font-medium bg-[#FAFAFA] border border-[#D6D6D6] rounded-xl px-3 text-[#3A3A3A] focus:outline-none focus:border-[#912D26]"
            >
              <option value="TODOS">🚌 Toda la Cooperativa (Consolidado Global)</option>
              {availableBuses.map((b) => (
                <option key={b.id} value={b.id}>
                  Bus {b.numeroDisco} ({b.placa} • {b.propietario || 'Socio'})
                </option>
              ))}
            </select>
          ) : currentUser?.buses && currentUser.buses.length > 1 ? (
            <select
              value={selectedBusId}
              onChange={(e) => setSelectedBusId(e.target.value)}
              className="w-full sm:w-auto h-9 text-xs font-medium bg-[#FAFAFA] border border-[#D6D6D6] rounded-xl px-3 text-[#3A3A3A] focus:outline-none focus:border-[#912D26]"
            >
              {currentUser.buses.map((b) => (
                <option key={b.id} value={b.id}>
                  Bus {b.numeroDisco} ({b.placa})
                </option>
              ))}
            </select>
          ) : null}
        </div>

        {/* Fecha, Ventana Histórica y Modo */}
        <Card className="rounded-2xl border border-[#D6D6D6] bg-white">
          <CardContent className="p-4 space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#912D26]/10 flex items-center justify-center shrink-0">
                <Calendar className="w-5 h-5 text-[#912D26]" />
              </div>
              <div className="flex-1">
                <Label className="text-xs font-medium text-[#3A3A3A]/60">Fecha de consulta</Label>
                <Input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="rounded-xl h-11 border-[#D6D6D6] mt-1"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#912D26]/10">
                <span className="text-xs font-semibold text-[#912D26]">{dayName}</span>
                <span className="text-[11px] text-[#912D26]/70">• {segmentLabel}</span>
              </div>

              <div className="inline-flex items-center gap-1 bg-[#FAFAFA] border border-[#D6D6D6] rounded-xl p-1">
                {MONTH_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setMonths(opt.value)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                      months === opt.value
                        ? 'bg-[#912D26] text-white'
                        : 'text-[#3A3A3A]/70 hover:text-[#3A3A3A]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#D6D6D6]/60">
              <div className="inline-flex items-center gap-1 bg-[#FAFAFA] border border-[#D6D6D6] rounded-xl p-1">
                <button
                  type="button"
                  onClick={() => setCompareMode('frecuencia')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    compareMode === 'frecuencia'
                      ? 'bg-[#3A3A3A] text-white'
                      : 'text-[#3A3A3A]/70 hover:text-[#3A3A3A]'
                  }`}
                >
                  Por Frecuencia
                </button>
                <button
                  type="button"
                  onClick={() => setCompareMode('vt')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1 ${
                    compareMode === 'vt'
                      ? 'bg-[#3A3A3A] text-white'
                      : 'text-[#3A3A3A]/70 hover:text-[#3A3A3A]'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  Por Turno VT
                </button>
              </div>

              {selectedBusId !== 'TODOS' && activeBusMeta?.tipoOperacion !== 'ALIMENTADOR_P' && (
                <button
                  type="button"
                  onClick={() => setIncludeAlimentadores((prev) => !prev)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                    includeAlimentadores
                      ? 'bg-[#912D26]/10 border-[#912D26]/40 text-[#912D26]'
                      : 'bg-white border-[#D6D6D6] text-[#3A3A3A]/70 hover:text-[#3A3A3A]'
                  }`}
                >
                  {includeAlimentadores ? 'Mostrando 114 (incl. P1–P3)' : 'Incluir P1–P3 (114)'}
                </button>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Selectores */}
        <Card className="rounded-2xl border border-[#912D26]/30 bg-[#912D26]/5">
          <CardContent className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#3A3A3A]/60 uppercase tracking-wide">
                {compareMode === 'frecuencia'
                  ? `${frecuencias.length} frecuencias oficiales disponibles`
                  : `${vtList.length} turnos VT oficiales disponibles`}
              </span>
              {catalogLoading && (
                <span className="inline-flex items-center gap-1 text-[11px] text-[#912D26]">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  Contando historial ({months}M)...
                </span>
              )}
            </div>

            {compareMode === 'frecuencia' ? (
              <>
                <div className="space-y-1.5">
                  <Label className="text-sm font-semibold text-[#3A3A3A]">Tu frecuencia</Label>
                  <select
                    value={freq1}
                    onChange={(e) => setFreq1(e.target.value)}
                    className="w-full h-11 rounded-xl border border-[#D6D6D6] bg-white px-3 text-sm text-[#3A3A3A]"
                  >
                    <option value="">Selecciona tu frecuencia...</option>
                    {frecuencias.map((f) => (
                      <option key={f.key} value={f.key}>
                        {f.label} ({f.recordsCount} reg.)
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex justify-center">
                  <div className="w-8 h-8 rounded-full bg-[#D6D6D6] flex items-center justify-center">
                    <ArrowLeftRight className="w-4 h-4 text-[#3A3A3A]/60" />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-sm font-semibold text-[#3A3A3A]">
                    Frecuencia a comparar
                  </Label>
                  <select
                    value={freq2}
                    onChange={(e) => setFreq2(e.target.value)}
                    className="w-full h-11 rounded-xl border border-[#D6D6D6] bg-white px-3 text-sm text-[#3A3A3A]"
                  >
                    <option value="">Selecciona frecuencia a comparar...</option>
                    {frecuencias
                      .filter((f) => f.key !== freq1)
                      .map((f) => (
                        <option key={f.key} value={f.key}>
                          {f.label} ({f.recordsCount} reg.)
                        </option>
                      ))}
                  </select>
                </div>
              </>
            ) : (
              <>
                <div className="space-y-1.5">
                  <Label className="text-sm font-semibold text-[#3A3A3A]">Tu turno VT</Label>
                  <select
                    value={vt1}
                    onChange={(e) => setVt1(e.target.value)}
                    className="w-full h-11 rounded-xl border border-[#D6D6D6] bg-white px-3 text-sm text-[#3A3A3A]"
                  >
                    <option value="">Selecciona tu turno VT...</option>
                    {vtList.map((vt) => (
                      <option key={vt.vtCode} value={vt.vtCode}>
                        {vt.label} ({vt.recordsCount} jorn.)
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex justify-center">
                  <div className="w-8 h-8 rounded-full bg-[#D6D6D6] flex items-center justify-center">
                    <ArrowLeftRight className="w-4 h-4 text-[#3A3A3A]/60" />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-sm font-semibold text-[#3A3A3A]">
                    Turno VT a comparar
                  </Label>
                  <select
                    value={vt2}
                    onChange={(e) => setVt2(e.target.value)}
                    className="w-full h-11 rounded-xl border border-[#D6D6D6] bg-white px-3 text-sm text-[#3A3A3A]"
                  >
                    <option value="">Selecciona turno VT a comparar...</option>
                    {vtList
                      .filter((vt) => vt.vtCode !== vt1)
                      .map((vt) => (
                        <option key={vt.vtCode} value={vt.vtCode}>
                          {vt.label} ({vt.recordsCount} jorn.)
                        </option>
                      ))}
                  </select>
                </div>
              </>
            )}

            {isSameSelection && (
              <p className="text-xs text-amber-700 font-medium">
                Selecciona dos opciones distintas para realizar la comparación.
              </p>
            )}

            <Button
              onClick={() => runCompare()}
              disabled={!canCompare}
              className="w-full h-12 rounded-xl bg-[#912D26] hover:bg-[#7A2520] text-white font-semibold text-sm"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
              {loading ? 'Comparando...' : 'Comparar'}
            </Button>
          </CardContent>
        </Card>

        {/* Top 3 Alternativas Recomendadas */}
        {compareMode === 'frecuencia' && freq1 && (recsLoading || recommendations.length > 0) && (
          <Card className="rounded-2xl border border-[#D6D6D6] bg-white">
            <CardContent className="p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#912D26]" />
                  <p className="text-xs font-bold text-[#3A3A3A] uppercase tracking-wider">
                    Top 3 Alternativas ({dayName} / {months}M)
                  </p>
                </div>
                {recsLoading && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#912D26]" />}
              </div>

              {recommendations.length > 0 ? (
                <div className="space-y-2">
                  {recommendations.map((rec, idx) => (
                    <div
                      key={rec.key}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#FAFAFA] border border-[#D6D6D6]/80"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-[#3A3A3A] truncate">
                          #{idx + 1} {rec.label}
                        </p>
                        <p className="text-[11px] text-[#3A3A3A]/70">
                          Mediana {formatUSD(rec.median)} • Prom. {formatUSD(rec.avg)} ({rec.basisCount}{' '}
                          reg.{' '}
                          {rec.basis === 'DIA_EXACTO'
                            ? dayName
                            : rec.basis === 'SEGMENTO'
                            ? segment === 'LUN_JUE'
                              ? 'Lun–Jue'
                              : 'Vie–Dom'
                            : 'gral.'}
                          )
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`text-xs font-bold ${
                            rec.deltaMedianVsBase > 0
                              ? 'text-green-700'
                              : rec.deltaMedianVsBase < 0
                              ? 'text-red-700'
                              : 'text-[#3A3A3A]/70'
                          }`}
                        >
                          {formatUSD(rec.deltaMedianVsBase, { signed: true })}
                        </span>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setFreq2(rec.key);
                            runCompare(rec.key);
                          }}
                          className="h-8 px-2.5 rounded-lg text-xs border-[#912D26]/40 text-[#912D26] hover:bg-[#912D26]/10"
                        >
                          Comparar
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </CardContent>
          </Card>
        )}

        {/* Resultados */}
        {result && (
          <>
            {result.basis !== 'DIA_EXACTO' && (
              <div className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs">
                <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
                <p>
                  {result.basis === 'SEGMENTO'
                    ? `Pocos registros exactos en ${result.dayName} (< 5). Comparación calculada con el bloque ${result.segmentLabel}.`
                    : `Pocos registros en ${result.dayName} y en ${result.segmentLabel}. Comparación calculada con el historial general de los últimos ${months} meses.`}
                </p>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              {[
                { label: result.freq1.label, stats: result.stats1, isWinner: result.winner === 'freq1' },
                { label: result.freq2.label, stats: result.stats2, isWinner: result.winner === 'freq2' },
              ].map((col, idx) => (
                <Card
                  key={idx}
                  className={`rounded-2xl border-2 ${
                    col.isWinner ? 'border-green-400 bg-green-50/50' : 'border-[#D6D6D6] bg-white'
                  }`}
                >
                  <CardContent className="p-3 space-y-2">
                    <p className="text-xs font-bold text-[#3A3A3A] truncate" title={col.label}>
                      {col.label}
                    </p>
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-[#3A3A3A]/60">Reg. ({result.dayName})</span>
                        <span className="font-semibold">{col.stats.countByDay}</span>
                      </div>
                      <div className="flex justify-between text-[11px]">
                        <span className="text-[#3A3A3A]/60">
                          Reg. ({result.segment === 'LUN_JUE' ? 'Lun–Jue' : 'Vie–Dom'})
                        </span>
                        <span className="font-semibold">{col.stats.countBySegment}</span>
                      </div>
                      <div className="flex justify-between text-[11px]">
                        <span className="text-[#3A3A3A]/60">Reg. ({months}M)</span>
                        <span className="font-semibold">{col.stats.count}</span>
                      </div>

                      <hr className="border-[#D6D6D6]" />
                      <p className="text-[10px] font-bold text-[#3A3A3A]/45 uppercase">
                        {result.basis === 'DIA_EXACTO'
                          ? result.dayName
                          : result.basis === 'SEGMENTO'
                          ? result.segment === 'LUN_JUE'
                            ? 'Lun–Jue'
                            : 'Vie–Dom'
                          : `General (${months}M)`}
                      </p>
                      <div className="flex justify-between text-xs font-bold">
                        <span className="text-[#3A3A3A]">Mediana</span>
                        <span className="text-[#912D26]">
                          {formatUSD(
                            result.basis === 'DIA_EXACTO'
                              ? col.stats.medianEfectivoByDay
                              : result.basis === 'SEGMENTO'
                              ? col.stats.medianEfectivoBySegment
                              : col.stats.medianEfectivo
                          )}
                        </span>
                      </div>
                      <div className="flex justify-between text-[11px]">
                        <span className="text-[#3A3A3A]/70">Promedio</span>
                        <span className="font-semibold">
                          {formatUSD(
                            result.basis === 'DIA_EXACTO'
                              ? col.stats.avgEfectivoByDay
                              : result.basis === 'SEGMENTO'
                              ? col.stats.avgEfectivoBySegment
                              : col.stats.avgEfectivo
                          )}
                        </span>
                      </div>

                      <hr className="border-[#D6D6D6]" />
                      <p className="text-[10px] font-bold text-[#3A3A3A]/45 uppercase">
                        Rango ({months}M)
                      </p>
                      <div className="flex justify-between text-[11px]">
                        <span className="text-[#3A3A3A]/60">Mín / Máx</span>
                        <span className="font-semibold">
                          {formatUSD(col.stats.minEfectivo)} – {formatUSD(col.stats.maxEfectivo)}
                        </span>
                      </div>
                      <div className="flex justify-between text-[11px]">
                        <span className="text-[#3A3A3A]/60">Prom. gral.</span>
                        <span className="font-semibold">{formatUSD(col.stats.avgEfectivo)}</span>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>

            <Card className="rounded-2xl border-2 border-[#912D26]/30 bg-white">
              <CardContent className="p-4">
                <div className="flex items-start gap-3">
                  {result.winner === 'freq1' ? (
                    <div className="w-10 h-10 rounded-xl bg-blue-100 flex items-center justify-center flex-shrink-0">
                      <TrendingUp className="w-5 h-5 text-blue-600" />
                    </div>
                  ) : result.winner === 'freq2' ? (
                    <div className="w-10 h-10 rounded-xl bg-green-100 flex items-center justify-center flex-shrink-0">
                      <TrendingDown className="w-5 h-5 text-green-600" />
                    </div>
                  ) : (
                    <div className="w-10 h-10 rounded-xl bg-gray-100 flex items-center justify-center flex-shrink-0">
                      <Minus className="w-5 h-5 text-gray-600" />
                    </div>
                  )}
                  <div>
                    <p className="font-semibold text-sm text-[#3A3A3A]">
                      {result.winner === 'tie'
                        ? 'Empate / Datos insuficientes'
                        : result.winner === 'freq1'
                        ? 'Mantén tu opción'
                        : 'Conviene cambiar'}
                    </p>
                    <p className="text-xs text-[#3A3A3A]/75 mt-1">{result.recommendation}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </>
        )}
      </main>
    </div>
  );
}
