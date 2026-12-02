'use client';

import React, { useMemo, useState, useEffect } from 'react';
import {
  X,
  FileText,
  Download,
  TrendingUp,
  TrendingDown,
  AlertCircle,
  Building2,
  Layers,
  Loader2,
  CheckCircle2,
} from 'lucide-react';
import { OwnerExpense } from '../../types/expenses';
import {
  generateOwnerIncomeStatementPDF,
  OwnerIncomeStatementData,
  RouteFinancialSummary,
} from '../../lib/generate-owner-income-pdf';
import {
  buildMonthlyAuditStatement,
  formatMonthNameES,
  formatUSD,
  MonthlyAuditStatementPayload,
} from '../../lib/monthly-audit-statement';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  busId: string;
  socioId?: string;
  selectedYearMonth: string; // ej: '2026-11'
  allExpenses: OwnerExpense[];
}

export default function OwnerIncomeStatementModal({
  isOpen,
  onClose,
  busId,
  socioId,
  selectedYearMonth,
  allExpenses,
}: Props) {
  const [backendStatement, setBackendStatement] = useState<MonthlyAuditStatementPayload | null>(null);
  const [loadingDB, setLoadingDB] = useState<boolean>(false);
  const [dbError, setDbError] = useState<string | null>(null);
  const [isGeneratingPDF, setIsGeneratingPDF] = useState<boolean>(false);

  const monthFormatted = formatMonthNameES(selectedYearMonth);

  useEffect(() => {
    if (!isOpen || !selectedYearMonth) return;

    let isMounted = true;
    const fetchMonthlyStatement = async () => {
      setLoadingDB(true);
      setDbError(null);
      try {
        const [yearStr, monthStr] = selectedYearMonth.split('-');
        const year = parseInt(yearStr, 10);
        const month = parseInt(monthStr, 10);

        const busParam = busId && busId !== 'TODOS' ? `&busId=${encodeURIComponent(busId)}` : '';
        const socioParam = socioId && socioId !== 'TODOS' ? `&socioId=${encodeURIComponent(socioId)}` : '';

        const res = await fetch(
          `/api/reports?type=estado-resultados&year=${year}&month=${month}${busParam}${socioParam}`
        );
        if (!res.ok) {
          throw new Error(`Error ${res.status}: no se pudo cargar el estado de resultados.`);
        }
        const data = await res.json();
        if (!isMounted) return;

        if (data?.estadoResultadosIntegral) {
          setBackendStatement(data.estadoResultadosIntegral as MonthlyAuditStatementPayload);
        } else {
          setBackendStatement(null);
        }
      } catch (err: unknown) {
        if (isMounted) {
          const msg = err instanceof Error ? err.message : 'Error consultando base de datos';
          console.warn('Consulta a /api/reports falló:', err);
          setDbError(msg);
          setBackendStatement(null);
        }
      } finally {
        if (isMounted) {
          setLoadingDB(false);
        }
      }
    };

    fetchMonthlyStatement();

    return () => {
      isMounted = false;
    };
  }, [isOpen, selectedYearMonth, busId, socioId]);

  const statement: MonthlyAuditStatementPayload = useMemo(() => {
    if (backendStatement) {
      return backendStatement;
    }

    const [yStr, mStr] = selectedYearMonth.split('-');
    const y = parseInt(yStr, 10);
    const m = parseInt(mStr, 10);
    const lastDay = Number.isFinite(y) && Number.isFinite(m) ? new Date(y, m, 0).getDate() : 30;
    const startDate = `${yStr}-${mStr}-01`;
    const endDate = `${yStr}-${mStr}-${String(lastDay).padStart(2, '0')}`;

    return buildMonthlyAuditStatement({
      busId,
      monthStr: selectedYearMonth,
      startDate,
      endDate,
      records: [],
      ownerExpenses: allExpenses,
      allowBus01DemoSamples: (!busId || busId === 'BUS-01' || busId === '01') && (!socioId || socioId === 'TODOS'),
    });
  }, [backendStatement, selectedYearMonth, busId, socioId, allExpenses]);

  const op = statement.auditoriaOperativa;
  const er = statement.estadoResultados;
  const conc = statement.conciliacion;
  const socioExp = statement.gastosSocio;

  const routeSummary: RouteFinancialSummary = useMemo(
    () => ({
      totalProduccionBruta: er.ingresosBrutos,
      efectivoRuta: er.efectivoRuta,
      cajaComun: er.cajaComun,
      sobrante: er.sobrante,
      totalEgresosRuta: er.totalEgresosRuta,
      gastosRutaDetalle: {
        diesel: er.gastosDiesel,
        otrosGastosCarretera: er.otrosGastosCarretera,
        totalGastosCarretera: er.totalGastosCarretera,
        totalTickets: er.totalTickets,
      },
      entregas: {
        entregaAyudante: er.entregaEfectivoAyudante,
        entregaCompania: er.entregaCompania,
        totalEntregado: er.totalEntregado,
      },
      kilometrosRecorridos: op.kilometrosRecorridos,
      frecuenciasRealizadas: op.frecuenciasRealizadas,
    }),
    [er, op]
  );

  const handleDownloadPDF = async () => {
    try {
      setIsGeneratingPDF(true);
      const reportData: OwnerIncomeStatementData = {
        busId: statement.busId,
        monthStr: statement.monthStr,
        monthFormatted: statement.monthFormatted,
        routeData: routeSummary,
        ownerExpenses: {
          categories: socioExp.categories,
          totalGastosSocio: socioExp.totalGastosSocio,
          totalPagadoEfectivoTransf: socioExp.totalPagadoEfectivoTransf,
          totalDeudasTalleresPendientes: socioExp.totalDeudasTalleresPendientes,
        },
        saldoLiquidarRuta: er.saldoLiquidarRuta,
        entregaEfectivoAyudante: er.entregaEfectivoAyudante,
        retencionCompania: er.entregaCompania,
        utilidadNetaRealBolsillo: er.utilidadNetaBolsillo,
        utilidadNetaConsolidada: er.utilidadNetaFinal,
        margenUtilidadPorcentaje: er.margenUtilidadFinalPct,
        statement,
      };
      await generateOwnerIncomeStatementPDF(reportData);
    } catch (err) {
      console.error('Error generando PDF de Estado de Resultados:', err);
    } finally {
      setIsGeneratingPDF(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-2 sm:p-4 animate-in fade-in duration-200">
      <div className="bg-white border border-gray-200 w-full max-w-lg rounded-3xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
        {/* CABECERA MODAL */}
        <div className="p-4 border-b border-gray-100 bg-[#912D26] text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-white/10 flex items-center justify-center border border-white/20">
              <FileText className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-black px-2 py-0.5 rounded bg-white text-[#912D26]">
                  {statement.busId}
                </span>
                <span className="text-xs font-semibold text-white/80">{monthFormatted}</span>
              </div>
              <h2 className="text-sm font-black tracking-tight mt-0.5">
                Estado de Resultados Integral (2 Páginas)
              </h2>
            </div>
          </div>

          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* CUERPO DEL ESTADO DE RESULTADOS */}
        <div className="p-4 space-y-4 overflow-y-auto flex-1 text-[#3A3A3A]">
          {/* INDICADOR DE CONEXIÓN Y AUDITORÍA */}
          <div className="flex items-center justify-between text-[11px] px-2.5 py-1.5 bg-gray-50 rounded-xl border border-gray-200">
            <div className="flex items-center gap-1.5 text-gray-600">
              {loadingDB ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#912D26]" />
              ) : dbError ? (
                <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
              ) : (
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
              )}
              <span>
                {loadingDB
                  ? 'Consolidando auditoría en servidor...'
                  : dbError
                    ? 'Error de conexión con servidor'
                    : 'Fuente Única de Verdad (Backend)'}
              </span>
            </div>
            <span className="text-[10px] font-bold text-gray-600">
              {op.frecuenciasRealizadas}/{op.frecuenciasProgramadas} frec. ({op.cumplimientoPct.toFixed(1)}%)
            </span>
          </div>

          {/* ALERTA DE DÍAS SIN REGISTRO DE CAJA */}
          {op.diasFaltantes > 0 && !loadingDB && (
            <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-[11px] text-amber-900 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">
                  Auditoría Operativa: {op.diasRegistrados}/{op.diasEsperados} días registrados
                </p>
                <p className="text-amber-800">
                  Falta(n) {op.diasFaltantes} fecha(s) sin caja:{' '}
                  {op.missingDates.map((d) => d.split('-').reverse().join('/')).join(', ')}
                </p>
              </div>
            </div>
          )}

          {/* TARJETA DESTACADA: UTILIDAD NETA FINAL DEL SOCIO */}
          <div
            className={`p-4 rounded-2xl border-2 flex items-center justify-between shadow-xs ${
              er.utilidadNetaFinal >= 0
                ? 'bg-emerald-50/70 border-emerald-300'
                : 'bg-rose-50/70 border-rose-300'
            }`}
          >
            <div>
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-gray-500 block">
                Utilidad Neta Final del Socio
              </span>
              <div className="flex items-baseline gap-2 mt-0.5">
                <span
                  className={`text-2xl font-black ${
                    er.utilidadNetaFinal >= 0 ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {formatUSD(er.utilidadNetaFinal)}
                </span>
                <span
                  className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                    er.utilidadNetaFinal >= 0
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-rose-100 text-rose-800'
                  }`}
                >
                  {er.margenUtilidadFinalPct.toFixed(1)}% margen
                </span>
              </div>
              <p className="text-[11px] text-gray-600 mt-1 font-medium">
                Ruta Entregado ({formatUSD(er.totalEntregado)}) (-) Gastos Socio ({formatUSD(er.gastosDirectosSocio)})
              </p>
            </div>
            <div
              className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${
                er.utilidadNetaFinal >= 0
                  ? 'bg-emerald-100 text-emerald-700'
                  : 'bg-rose-100 text-rose-700'
              }`}
            >
              {er.utilidadNetaFinal >= 0 ? (
                <TrendingUp className="w-6 h-6 stroke-[2.5]" />
              ) : (
                <TrendingDown className="w-6 h-6 stroke-[2.5]" />
              )}
            </div>
          </div>

          {/* KPIs DE EFICIENCIA FÍSICA */}
          <div className="grid grid-cols-3 gap-2 text-xs">
            <div className="p-2 rounded-xl bg-gray-50 border border-gray-200">
              <span className="text-[10px] text-gray-500 font-bold block">Km Recorridos</span>
              <span className="text-sm font-extrabold text-[#3A3A3A]">
                {new Intl.NumberFormat('en-US').format(Math.round(op.kilometrosRecorridos))} km
              </span>
            </div>
            <div className="p-2 rounded-xl bg-gray-50 border border-gray-200">
              <span className="text-[10px] text-gray-500 font-bold block">Ingreso / Km</span>
              <span className="text-sm font-extrabold text-emerald-700">
                {formatUSD(op.ingresoPorKm)}/km
              </span>
            </div>
            <div className="p-2 rounded-xl bg-gray-50 border border-gray-200">
              <span className="text-[10px] text-gray-500 font-bold block">Diésel / Km</span>
              <span className="text-sm font-extrabold text-amber-700">
                {formatUSD(op.dieselPorKm)}/km
              </span>
            </div>
          </div>

          {/* CASCADA FINANCIERA PASO A PASO */}
          <div className="bg-gray-50 border border-gray-200 rounded-2xl p-3.5 space-y-2.5">
            <h3 className="text-xs font-black text-[#3A3A3A] uppercase tracking-wider flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-[#912D26]" />
              <span>Cascada Contable y Conciliación</span>
            </h3>

            <div className="space-y-2 text-xs">
              {/* 1. Ingresos Brutos */}
              <div className="p-2.5 rounded-xl bg-white border border-gray-200 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#3A3A3A]">
                    (+) Ingresos Brutos ({op.frecuenciasRealizadas} real. / {op.frecuenciasProgramadas} prog.)
                  </span>
                  <span className="font-extrabold text-emerald-700">
                    {formatUSD(er.ingresosBrutos, { signed: true })}
                  </span>
                </div>
                <div className="flex justify-between text-[11px] text-gray-500 pt-1 border-t border-gray-100">
                  <span>Efectivo Ruta: {formatUSD(er.efectivoRuta)}</span>
                  <span>Caja Común: {formatUSD(er.cajaComun)}</span>
                </div>
              </div>

              {/* 2. Total Egresos de Ruta */}
              <div className="p-2.5 rounded-xl bg-white border border-gray-200 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#3A3A3A]">(-) Total Egresos de Carretera</span>
                  <span className="font-extrabold text-orange-700">
                    -{formatUSD(er.totalEgresosRuta)}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-gray-100 text-[11px] text-gray-500">
                  <div className="flex justify-between">
                    <span>Diésel ({er.pctDiesel.toFixed(1)}%):</span>
                    <span className="font-semibold text-gray-700">{formatUSD(er.gastosDiesel)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Otros Ruta:</span>
                    <span className="font-semibold text-gray-700">
                      {formatUSD(er.otrosGastosCarretera)}
                    </span>
                  </div>
                  <div className="flex justify-between col-span-2">
                    <span>Tickets Terminal / Andén:</span>
                    <span className="font-semibold text-gray-700">{formatUSD(er.totalTickets)}</span>
                  </div>
                </div>
              </div>

              {/* 3. Saldo a Liquidar & Cuadre */}
              <div className="p-2.5 rounded-xl bg-amber-50/60 border border-amber-200 space-y-1">
                <div className="flex items-center justify-between font-bold">
                  <span>(=) Saldo a Liquidar de Ruta:</span>
                  <span className="text-amber-900 font-black">{formatUSD(er.saldoLiquidarRuta)}</span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-gray-600 pt-1 border-t border-amber-100">
                  <span>• Entrega Ayudante (Socio):</span>
                  <span className="font-bold text-emerald-700">
                    {formatUSD(er.entregaEfectivoAyudante)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-gray-600">
                  <span>• Entrega Compañía (Retención):</span>
                  <span className="font-bold text-blue-700">{formatUSD(er.entregaCompania)}</span>
                </div>
                <div className="flex items-center justify-between text-[11px] pt-1 border-t border-amber-200">
                  <span className="flex items-center gap-1 font-bold text-emerald-800">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {conc.cuadra ? 'CUADRE EXACTO' : 'DESCUADRE'}
                  </span>
                  <span className="font-bold text-gray-700">Delta: {formatUSD(conc.delta)}</span>
                </div>
              </div>

              {/* 4. Gastos Directos del Socio */}
              <div className="p-2.5 rounded-xl bg-white border border-gray-200 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#3A3A3A]">
                    (-) Gastos Directos del Socio (8 Categorías)
                  </span>
                  <span className="font-extrabold text-rose-700">
                    -{formatUSD(er.gastosDirectosSocio)}
                  </span>
                </div>
                <div className="flex items-center justify-between pt-1 border-t border-gray-100 text-[11px] text-gray-500">
                  <span>Pagado: {formatUSD(socioExp.totalPagadoEfectivoTransf)}</span>
                  <span className="text-amber-700 font-semibold">
                    Saldo Deuda: {formatUSD(socioExp.totalDeudasTalleresPendientes)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* DESGLOSE POR CATEGORÍAS DE GASTOS DEL SOCIO */}
          <div className="space-y-2">
            <h3 className="text-xs font-black text-[#3A3A3A] uppercase tracking-wider flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-[#912D26]" />
              <span>Detalle de Gastos Directos del Socio</span>
            </h3>

            <div className="border border-gray-200 rounded-2xl overflow-hidden divide-y divide-gray-100 text-xs">
              {socioExp.categories.map((cat) => (
                <div
                  key={cat.id}
                  className={`p-2.5 flex items-center justify-between ${
                    cat.totalAmount > 0 ? 'bg-white' : 'bg-gray-50/50 text-gray-400'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-sm">{cat.icon}</span>
                    <div className="min-w-0">
                      <span className={`font-bold block truncate ${cat.totalAmount > 0 ? 'text-[#3A3A3A]' : ''}`}>
                        {cat.name}
                      </span>
                      <span className="text-[10px] text-gray-500 block truncate">
                        {cat.count} {cat.count === 1 ? 'registro' : 'registros'}
                        {cat.detalles?.[0]?.date
                          ? ` • ${cat.detalles[0].date.split('-').reverse().slice(0, 2).join('/')} ${cat.detalles[0].description}`
                          : ''}
                      </span>
                    </div>
                  </div>
                  <div className="text-right shrink-0 ml-2">
                    <span
                      className={`font-extrabold block ${
                        cat.totalAmount > 0 ? 'text-[#3A3A3A]' : 'text-gray-400'
                      }`}
                    >
                      {formatUSD(cat.totalAmount)}
                    </span>
                    {cat.pendingBalance > 0 && (
                      <span className="text-[10px] font-bold text-rose-600 block">
                        Debe: {formatUSD(cat.pendingBalance)}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* FOOTER CON BOTÓN DESCARGA PDF */}
        <div className="p-4 border-t border-gray-100 bg-gray-50 flex flex-col sm:flex-row gap-2">
          <button
            type="button"
            onClick={handleDownloadPDF}
            disabled={isGeneratingPDF || loadingDB}
            className="flex-1 py-3 px-4 rounded-xl bg-[#912D26] hover:bg-[#7a241e] text-white font-extrabold text-sm flex items-center justify-center gap-2 transition active:scale-[0.98] shadow-md disabled:opacity-60"
          >
            {isGeneratingPDF ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            <span>
              {isGeneratingPDF ? 'Generando PDF...' : 'Descargar Estado de Resultados (PDF 2 Páginas)'}
            </span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="py-3 px-4 rounded-xl bg-white border border-gray-200 hover:bg-gray-100 text-gray-700 font-bold text-sm transition"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}
