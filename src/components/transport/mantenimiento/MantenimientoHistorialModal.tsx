'use client';

import React, { useEffect, useMemo, useState } from 'react';

function normalizeSearchText(text: string): string {
  return (text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}
import {
  AlertTriangle,
  Building2,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Edit3,
  FileDown,
  Filter,
  History,
  Layers,
  RefreshCw,
  Search,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import { CATALOGO_MAESTRO_HINO_AK } from '@/lib/mantenimiento-catalogo';
import { getBusOdometerForDate } from '@/lib/fleet-storage';
import { saveOwnerExpense, getOwnerExpenses } from '@/lib/owner-expenses-storage';
import {
  updateParadaDetalleLocal,
  type ParadaPagoRegistro,
  type PiezaRepuestoItem,
} from '@/lib/paradas-vt-storage';
import {
  calcularComparativasHistoricas,
  calcularResumenPeriodoHistorial,
  construirHojasDeVidaPorComponente,
  filtrarParadasPorRangoFechas,
  formatTrabajoLegible,
  getParadaOdometer,
  getShortCatalogName,
  isPagadorChoferReal,
  resolverRangoPreset,
  validarRangoMaximo6Meses,
  type HojaDeVidaComponente,
  type PeriodoPresetHistorial,
} from '@/lib/mantenimiento-historial-analytics';
import { generateMantenimientoHistorialPDF } from '@/lib/generate-mantenimiento-historial-pdf';

export interface MantenimientoHistorialModalProps {
  isOpen: boolean;
  onClose: () => void;
  busId: string;
  disco: string;
  busPlaca?: string;
  kmActual: number;
  paradas: ParadaPagoRegistro[];
  puedeAnular?: boolean;
  onSolicitarAnular?: (parada: ParadaPagoRegistro) => void;
  onSincronizar?: () => void | Promise<void>;
  isSyncing?: boolean;
  onParadasUpdated?: () => void;
}

export function MantenimientoHistorialModal({
  isOpen,
  onClose,
  busId,
  disco,
  busPlaca,
  kmActual,
  paradas,
  puedeAnular = false,
  onSolicitarAnular,
  onSincronizar,
  isSyncing = false,
  onParadasUpdated,
}: MantenimientoHistorialModalProps) {
  const { toast } = useToast();

  const [tabActiva, setTabActiva] = useState<'CRONOLOGIA' | 'COMPONENTES'>('CRONOLOGIA');
  const [busqueda, setBusqueda] = useState('');
  const [filtroPagador, setFiltroPagador] = useState<'TODOS' | 'SOCIO' | 'AYUDANTE' | 'CHOFER'>('TODOS');
  const [filtroTipo, setFiltroTipo] = useState<'TODOS' | 'PREVENTIVO' | 'RUTA' | 'ACLARAR'>('TODOS');
  const [rangoVista, setRangoVista] = useState<'TODO' | '1M' | '3M' | '6M'>('TODO');

  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [mostrarSinMovimiento, setMostrarSinMovimiento] = useState(false);

  const [mostrarPanelPdf, setMostrarPanelPdf] = useState(false);
  const [pdfPreset, setPdfPreset] = useState<PeriodoPresetHistorial>('1M');
  const rangoInicial1M = useMemo(() => resolverRangoPreset('1M'), []);
  const [pdfDesde, setPdfDesde] = useState(rangoInicial1M.desde);
  const [pdfHasta, setPdfHasta] = useState(rangoInicial1M.hasta);
  const [pdfAlcance, setPdfAlcance] = useState<'TODO_BUS' | 'FILTRO_ACTUAL'>('TODO_BUS');

  const [paradaEditando, setParadaEditando] = useState<ParadaPagoRegistro | null>(null);
  const [editDetalle, setEditDetalle] = useState('');
  const [editOdometro, setEditOdometro] = useState('');
  const [editTaller, setEditTaller] = useState('');
  const [editFactura, setEditFactura] = useState('');
  const [editNotas, setEditNotas] = useState('');
  const [editCodigos, setEditCodigos] = useState<string[]>([]);
  const [editBusquedaCodigo, setEditBusquedaCodigo] = useState('');
  const [editIncluyeLlantas, setEditIncluyeLlantas] = useState(false);
  const [editLlantaCantidad, setEditLlantaCantidad] = useState('2');
  const [editLlantaCondicion, setEditLlantaCondicion] = useState<'NUEVA' | 'REENCAUCHE' | 'USADA'>('NUEVA');
  const [editLlantaEje, setEditLlantaEje] = useState<'DELANTERO' | 'POSTERIOR' | 'AMBOS'>('POSTERIOR');
  const [guardandoDetalle, setGuardandoDetalle] = useState(false);

  // Reiniciar filtros transitorios al abrir el modal para evitar quedar atrapado en una búsqueda o filtro vacío previo
  useEffect(() => {
    if (isOpen) {
      setBusqueda('');
      setFiltroPagador('TODOS');
      setFiltroTipo('TODOS');
      setRangoVista('TODO');
      setExpandedKey(null);
    }
  }, [isOpen]);

  const paradasActivasBus = useMemo(
    () => (paradas || []).filter((p) => p && p.estado !== 'ANULADO'),
    [paradas]
  );

  const comparativasGlobales = useMemo(
    () => calcularComparativasHistoricas(paradasActivasBus),
    [paradasActivasBus]
  );

  const paradasPorRangoVista = useMemo(() => {
    if (rangoVista === 'TODO') return filtrarParadasPorRangoFechas(paradasActivasBus);
    const { desde, hasta } = resolverRangoPreset(rangoVista);
    return filtrarParadasPorRangoFechas(paradasActivasBus, desde, hasta);
  }, [paradasActivasBus, rangoVista]);

  const paradasEnriquecidas = useMemo(() => {
    return paradasPorRangoVista.map((p) => ({
      parada: p,
      trabajo: formatTrabajoLegible(p),
      comparativa: comparativasGlobales.get(p.id),
      esChofer: isPagadorChoferReal(p),
    }));
  }, [paradasPorRangoVista, comparativasGlobales]);

  const conteosFiltros = useMemo(() => {
    let preventivos = 0;
    let ruta = 0;
    let aclarar = 0;
    let socio = 0;
    let ayudante = 0;
    let chofer = 0;
    for (const { parada, trabajo, esChofer } of paradasEnriquecidas) {
      if (trabajo.esArregloRuta) ruta++;
      else preventivos++;
      if (trabajo.necesitaAclaracion) aclarar++;
      if (esChofer) chofer++;
      else if (parada.pagador === 'AYUDANTE') ayudante++;
      else socio++;
    }
    return {
      total: paradasEnriquecidas.length,
      preventivos,
      ruta,
      aclarar,
      socio,
      ayudante,
      chofer,
    };
  }, [paradasEnriquecidas]);

  const hayFiltrosActivos =
    busqueda.trim().length > 0 ||
    filtroPagador !== 'TODOS' ||
    filtroTipo !== 'TODOS' ||
    rangoVista !== 'TODO';

  const limpiarTodosFiltros = () => {
    setBusqueda('');
    setFiltroPagador('TODOS');
    setFiltroTipo('TODOS');
    setRangoVista('TODO');
  };

  const paradasFiltradas = useMemo(() => {
    const q = normalizeSearchText(busqueda.trim());
    return paradasEnriquecidas.filter(({ parada, trabajo, esChofer }) => {
      if (filtroPagador === 'CHOFER' && !esChofer) return false;
      if (filtroPagador === 'AYUDANTE' && (esChofer || parada.pagador !== 'AYUDANTE')) return false;
      if (filtroPagador === 'SOCIO' && (esChofer || parada.pagador === 'AYUDANTE')) return false;

      if (filtroTipo === 'PREVENTIVO' && trabajo.esArregloRuta) return false;
      if (filtroTipo === 'RUTA' && !trabajo.esArregloRuta) return false;
      if (filtroTipo === 'ACLARAR' && !trabajo.necesitaAclaracion) return false;

      if (q) {
        const piezasTxt = (parada.piezasRepuesto || [])
          .map((pz) => `${pz.descripcion || ''} ${pz.marca || ''}`)
          .join(' ');
        const haystack = normalizeSearchText(
          [
            trabajo.tituloTrabajo,
            trabajo.subtituloTecnico,
            trabajo.chipsItems.join(' '),
            trabajo.codigosResueltos.join(' '),
            trabajo.sistemaBadge,
            parada.estacionNombre || '',
            parada.detalleTrabajo || '',
            parada.notas || '',
            (parada.itemsRealizados || []).join(' '),
            piezasTxt,
            parada.taller || '',
            parada.factura || '',
            parada.fecha || '',
            String(getParadaOdometer(parada)),
          ].join(' ')
        );
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [paradasEnriquecidas, busqueda, filtroPagador, filtroTipo]);

  const resumenVista = useMemo(
    () =>
      calcularResumenPeriodoHistorial(
        paradasFiltradas.map((e) => e.parada),
        comparativasGlobales
      ),
    [paradasFiltradas, comparativasGlobales]
  );

  const hojasComponentes = useMemo(() => {
    const todas = construirHojasDeVidaPorComponente(
      paradasFiltradas.map((e) => e.parada),
      comparativasGlobales
    );
    const q = normalizeSearchText(busqueda.trim());
    return todas.filter((h) => {
      if (!mostrarSinMovimiento && h.eventosCount === 0) return false;
      if (q) {
        const eventosTxt = h.eventos
          .map(
            (ev) =>
              `${ev.trabajo.tituloTrabajo} ${ev.parada.detalleTrabajo || ''} ${ev.parada.taller || ''}`
          )
          .join(' ');
        const txt = normalizeSearchText(`${h.nombre} ${h.grupoLabel} ${h.codigo || ''} ${eventosTxt}`);
        if (!txt.includes(q)) return false;
      }
      return true;
    });
  }, [paradasFiltradas, comparativasGlobales, mostrarSinMovimiento, busqueda]);

  const validacionRangoPdf = useMemo(
    () => validarRangoMaximo6Meses(pdfDesde, pdfHasta),
    [pdfDesde, pdfHasta]
  );

  const paradasParaPdf = useMemo(() => {
    if (!validacionRangoPdf.valido) return [];
    const base =
      pdfAlcance === 'FILTRO_ACTUAL'
        ? paradasFiltradas.map((e) => e.parada)
        : paradasActivasBus;
    return filtrarParadasPorRangoFechas(base, pdfDesde, pdfHasta);
  }, [validacionRangoPdf.valido, pdfAlcance, paradasFiltradas, paradasActivasBus, pdfDesde, pdfHasta]);

  if (!isOpen) return null;

  const aplicarPresetPdf = (preset: '1M' | '3M' | '6M') => {
    setPdfPreset(preset);
    const { desde, hasta } = resolverRangoPreset(preset);
    setPdfDesde(desde);
    setPdfHasta(hasta);
  };

  const handleDescargarPdfCompleto = async () => {
    if (!validacionRangoPdf.valido) {
      toast({
        title: 'Rango inválido',
        description: validacionRangoPdf.mensajeError || 'El rango máximo permitido es de 6 meses.',
        variant: 'destructive',
      });
      return;
    }
    const presetLabel =
      pdfPreset === '1M'
        ? 'Último Mes (1M)'
        : pdfPreset === '3M'
        ? 'Últimos 3 Meses (3M)'
        : pdfPreset === '6M'
        ? 'Últimos 6 Meses (6M)'
        : 'Rango Personalizado';

    await generateMantenimientoHistorialPDF({
      busDisco: disco,
      busPlaca,
      desde: pdfDesde,
      hasta: pdfHasta,
      presetLabel,
      modo: 'COMPLETO',
      paradasPeriodo: paradasParaPdf,
      paradasCompletaBus: paradasActivasBus,
      alcanceTexto: pdfAlcance === 'FILTRO_ACTUAL' ? 'Filtro actual' : 'Historial completo',
    });

    toast({
      title: 'PDF generado',
      description: `Se descargó el reporte técnico (${paradasParaPdf.length} registros).`,
    });
  };

  const handleDescargarPdfItem = async (hoja: HojaDeVidaComponente) => {
    const fechas = hoja.eventos.map((e) => e.parada.fecha).filter(Boolean).sort();
    const desde = fechas[0] || pdfDesde;
    const hasta = fechas[fechas.length - 1] || pdfHasta;
    await generateMantenimientoHistorialPDF({
      busDisco: disco,
      busPlaca,
      desde,
      hasta,
      presetLabel: `Hoja de vida (${hoja.eventosCount} cambios)`,
      modo: 'ITEM',
      paradasPeriodo: hoja.eventos.map((e) => e.parada),
      paradasCompletaBus: paradasActivasBus,
      itemFiltro: hoja,
    });
    toast({
      title: 'PDF de componente descargado',
      description: `Se generó la hoja de vida de "${hoja.nombre}".`,
    });
  };

  const abrirModalAclarar = (parada: ParadaPagoRegistro) => {
    const trabajo = formatTrabajoLegible(parada);
    const odoActual = getParadaOdometer(parada);

    setParadaEditando(parada);
    setEditDetalle(trabajo.tituloTrabajo);
    setEditOdometro(odoActual > 0 ? String(odoActual) : '');
    if (odoActual <= 0 && parada.fecha) {
      getBusOdometerForDate(disco, parada.fecha)
        .then((res) => {
          const kmSug = Number(res?.kmFinal) || 0;
          if (kmSug > 0) {
            setEditOdometro((prev) => (prev ? prev : String(kmSug)));
          }
        })
        .catch(() => {});
    }
    setEditTaller(parada.taller || '');
    setEditFactura(parada.factura || '');
    setEditNotas(parada.impresionesGenerales || '');
    setEditCodigos(trabajo.codigosResueltos);
    setEditBusquedaCodigo('');

    if (trabajo.llantasInfo.esLlanta && trabajo.llantasInfo.tipoTrabajo === 'COMPRA_CAMBIO') {
      setEditIncluyeLlantas(true);
      setEditLlantaCantidad(String(Math.max(1, trabajo.llantasInfo.cantidad || 1)));
      setEditLlantaCondicion(
        trabajo.llantasInfo.condicion === 'REENCAUCHE'
          ? 'REENCAUCHE'
          : trabajo.llantasInfo.condicion === 'USADA'
          ? 'USADA'
          : 'NUEVA'
      );
      setEditLlantaEje(
        trabajo.llantasInfo.eje === 'DELANTERO'
          ? 'DELANTERO'
          : trabajo.llantasInfo.eje === 'AMBOS'
          ? 'AMBOS'
          : 'POSTERIOR'
      );
    } else {
      setEditIncluyeLlantas(false);
      setEditLlantaCantidad('2');
      setEditLlantaCondicion('NUEVA');
      setEditLlantaEje('POSTERIOR');
    }
  };

  const toggleCodigoEdit = (codigo: string) => {
    setEditCodigos((prev) =>
      prev.includes(codigo) ? prev.filter((c) => c !== codigo) : [...prev, codigo]
    );
  };

  const handleGuardarAclaracion = async () => {
    if (!paradaEditando) return;
    const detalleLimpio = editDetalle.trim();
    if (!detalleLimpio && editCodigos.length === 0 && !editIncluyeLlantas) {
      toast({
        title: 'Falta detalle',
        description: 'Escribe qué trabajo se realizó o selecciona al menos un ítem del catálogo.',
        variant: 'destructive',
      });
      return;
    }

    setGuardandoDetalle(true);
    try {
      const odoNum = parseInt(editOdometro.replace(/[^\d]/g, ''), 10) || 0;
      const nombresItems = editCodigos.map((c) => getShortCatalogName(c));

      const piezasActualizadas: PiezaRepuestoItem[] = [...(paradaEditando.piezasRepuesto || [])].filter(
        (pz) => !/^(?:\d+x\s*)?(?:Llanta|Reencauche)/i.test(pz.descripcion || '')
      );

      let llantasTag = '';
      if (editIncluyeLlantas) {
        const qty = Math.max(1, Math.min(12, parseInt(editLlantaCantidad, 10) || 1));
        llantasTag = `[LLANTAS:${qty}|${editLlantaCondicion}|${editLlantaEje}]`;
        const tipoLbl =
          editLlantaCondicion === 'REENCAUCHE'
            ? 'Reencauche'
            : editLlantaCondicion === 'USADA'
            ? 'Llanta usada'
            : 'Llanta nueva';
        const ejeLbl =
          editLlantaEje === 'DELANTERO'
            ? 'Eje Delantero'
            : editLlantaEje === 'POSTERIOR'
            ? 'Eje Posterior'
            : 'Ambos Ejes';
        piezasActualizadas.push({
          descripcion: `${qty}x ${tipoLbl} (${ejeLbl})`,
          esOriginal: editLlantaCondicion === 'NUEVA',
          marca: tipoLbl,
        });
      }

      const detalleFinal =
        detalleLimpio ||
        (editIncluyeLlantas
          ? `${editLlantaCantidad} ${editLlantaCondicion.toLowerCase()} (${editLlantaEje.toLowerCase()})`
          : nombresItems.join(' + '));

      updateParadaDetalleLocal(paradaEditando.id, {
        detalleTrabajo: detalleFinal,
        codigosMantenimiento: editCodigos,
        itemsRealizados: nombresItems.length > 0 ? nombresItems : paradaEditando.itemsRealizados,
        piezasRepuesto: piezasActualizadas,
        impresionesGenerales: editNotas.trim() || undefined,
        odometroKm: odoNum > 0 ? odoNum : paradaEditando.odometroKm,
        odometroServicio: odoNum > 0 ? odoNum : paradaEditando.odometroServicio,
        taller: editTaller.trim() || paradaEditando.taller,
        factura: editFactura.trim() || undefined,
      });

      const relatedExpenseId =
        paradaEditando.ownerExpenseId ||
        (paradaEditando.id.startsWith('PARADA-RETRO-')
          ? paradaEditando.id.replace('PARADA-RETRO-', '')
          : null);

      if (relatedExpenseId) {
        const tagsPart = [
          editCodigos.length > 0 ? `[${editCodigos.join(', ')}]` : '',
          llantasTag,
          odoNum > 0 ? `(Km ${odoNum.toLocaleString()})` : '',
        ]
          .filter(Boolean)
          .join(' ');
        const newDescription = `${detalleFinal}${tagsPart ? ` ${tagsPart}` : ''}${
          editTaller.trim() ? ` - ${editTaller.trim()}` : ''
        }`;

        const allExp = getOwnerExpenses(busId);
        const matchExp = allExp.find((e) => e.id === relatedExpenseId);
        if (matchExp) {
          saveOwnerExpense({
            ...matchExp,
            description: newDescription,
            provider: editTaller.trim() || matchExp.provider,
            comprobanteRef: editFactura.trim() ? `Fac: ${editFactura.trim()}` : matchExp.comprobanteRef,
            impresionesGenerales: editNotas.trim() || matchExp.impresionesGenerales,
            piezasRepuesto: piezasActualizadas,
          });
        }

        try {
          await fetch('/api/owner-expenses', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id: relatedExpenseId,
              description: newDescription,
              provider: editTaller.trim() || undefined,
              comprobanteRef: editFactura.trim() ? `Fac: ${editFactura.trim()}` : undefined,
            }),
          });
        } catch (syncErr) {
          console.warn('Aviso al sincronizar aclaración en nube:', syncErr);
        }
      }

      toast({
        title: 'Detalle actualizado',
        description: 'El registro ahora muestra los trabajos e ítems con claridad sin alterar montos.',
      });
      setParadaEditando(null);
      onParadasUpdated?.();
    } finally {
      setGuardandoDetalle(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white rounded-t-3xl sm:rounded-3xl border border-slate-200 w-full max-w-3xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        <div className="w-10 h-1.5 rounded-full bg-slate-300 mx-auto mt-2.5 sm:hidden shrink-0" />

        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0 bg-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-[#053225]/10 text-[#053225] flex items-center justify-center shrink-0">
              <History className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-sm sm:text-base text-slate-900 truncate">
                Historial de Mantenimientos
              </h3>
              <p className="text-xs text-slate-500 flex items-center gap-1.5 truncate">
                <span>Unidad {disco}</span>
                {busPlaca && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{busPlaca}</span>
                  </>
                )}
                {kmActual > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{kmActual.toLocaleString()} km</span>
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onSincronizar && (
              <button
                type="button"
                onClick={() => void onSincronizar()}
                disabled={isSyncing}
                className="min-h-[40px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
                title="Sincronizar con servidor"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">{isSyncing ? 'Sincronizando' : 'Sincronizar'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setMostrarPanelPdf((v) => !v)}
              className={`min-h-[40px] px-3 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                mostrarPanelPdf
                  ? 'bg-[#053225] text-white'
                  : 'bg-[#053225]/10 hover:bg-[#053225]/15 text-[#053225]'
              }`}
            >
              <FileDown className="w-4 h-4 shrink-0" />
              <span>Exportar PDF</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] min-w-[40px] rounded-xl bg-slate-100 text-slate-600 hover:bg-slate-200 flex items-center justify-center transition cursor-pointer"
              aria-label="Cerrar historial"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {mostrarPanelPdf && (
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 space-y-2.5 shrink-0">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-[#053225]" />
                Exportar reporte PDF (máximo 6 meses)
              </span>
              <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl">
                {(['1M', '3M', '6M'] as const).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => aplicarPresetPdf(preset)}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                      pdfPreset === preset
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {preset === '1M' ? '1 Mes' : preset === '3M' ? '3 Meses' : '6 Meses'}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setPdfPreset('PERSONALIZADO')}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                    pdfPreset === 'PERSONALIZADO'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Rango
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-end">
              <div>
                <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                  Desde
                </label>
                <Input
                  type="date"
                  value={pdfDesde}
                  onChange={(e) => {
                    setPdfPreset('PERSONALIZADO');
                    setPdfDesde(e.target.value);
                  }}
                  className="h-10 text-xs bg-white font-mono"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                  Hasta
                </label>
                <Input
                  type="date"
                  value={pdfHasta}
                  onChange={(e) => {
                    setPdfPreset('PERSONALIZADO');
                    setPdfHasta(e.target.value);
                  }}
                  className="h-10 text-xs bg-white font-mono"
                />
              </div>
              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-1 text-[11px] text-slate-600">
                  <button
                    type="button"
                    onClick={() => setPdfAlcance('TODO_BUS')}
                    className={`px-2 py-1 rounded-lg font-medium cursor-pointer ${
                      pdfAlcance === 'TODO_BUS' ? 'bg-slate-200 text-slate-900' : 'text-slate-500'
                    }`}
                  >
                    Todo el bus
                  </button>
                  <button
                    type="button"
                    onClick={() => setPdfAlcance('FILTRO_ACTUAL')}
                    className={`px-2 py-1 rounded-lg font-medium cursor-pointer ${
                      pdfAlcance === 'FILTRO_ACTUAL' ? 'bg-slate-200 text-slate-900' : 'text-slate-500'
                    }`}
                  >
                    Solo filtro actual
                  </button>
                </div>
                <Button
                  type="button"
                  disabled={!validacionRangoPdf.valido}
                  onClick={handleDescargarPdfCompleto}
                  className="h-10 bg-[#053225] hover:bg-[#074734] text-white text-xs font-bold rounded-xl cursor-pointer disabled:opacity-50"
                >
                  <FileDown className="w-4 h-4 mr-1.5" />
                  Descargar PDF ({paradasParaPdf.length} reg.)
                </Button>
              </div>
            </div>

            {!validacionRangoPdf.valido && (
              <p className="text-xs font-semibold text-rose-700 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{validacionRangoPdf.mensajeError}</span>
              </p>
            )}
          </div>
        )}

        <div className="px-4 py-2.5 bg-slate-50/70 border-b border-slate-200 shrink-0">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="p-2.5 rounded-xl bg-white border border-slate-200">
              <span className="text-[11px] text-slate-500 block">Invertido</span>
              <span className="text-sm font-bold text-slate-900 font-mono tabular-nums">
                ${resumenVista.totalInvertido.toFixed(2)}
              </span>
              <span className="text-[11px] text-slate-500 block">
                {resumenVista.totalServicios} trabajos
                {resumenVista.costoPorKm > 0 ? ` · $${resumenVista.costoPorKm.toFixed(3)}/km` : ''}
              </span>
            </div>

            <div className="p-2.5 rounded-xl bg-white border border-slate-200">
              <span className="text-[11px] text-slate-500 block">Preventivo vs Ruta</span>
              <span className="text-sm font-bold text-slate-900 font-mono tabular-nums">
                {resumenVista.porcentajePreventivo}% / {resumenVista.porcentajeRuta}%
              </span>
              <span className="text-[11px] text-slate-500 block">
                {resumenVista.totalPreventivos} prev · {resumenVista.totalArreglosRuta} ruta
              </span>
            </div>

            <div className="p-2.5 rounded-xl bg-white border border-slate-200">
              <span className="text-[11px] text-slate-500 block">Llantas y Zapatas</span>
              <span className="text-sm font-bold text-slate-900 font-mono tabular-nums">
                {resumenVista.llantasCompradasTotal} llantas · {resumenVista.zapatasCambios.total} zap.
              </span>
              <span className="text-[11px] text-slate-500 block">
                {resumenVista.llantasNuevas} nva · {resumenVista.llantasReencauches} reenc · {resumenVista.llantasServiciosMenores} parch
              </span>
            </div>

            <div className="p-2.5 rounded-xl bg-white border border-slate-200">
              <span className="text-[11px] text-slate-500 block">Atención Técnica</span>
              <span
                className={`text-sm font-bold font-mono tabular-nums ${
                  resumenVista.alertasPrematurasCount > 0 ? 'text-rose-700' : 'text-slate-900'
                }`}
              >
                {resumenVista.alertasPrematurasCount} alertas
              </span>
              <span className="text-[11px] text-slate-500 block">
                {resumenVista.porAclararCount > 0
                  ? `${resumenVista.porAclararCount} por aclarar`
                  : 'Registros claros'}
              </span>
            </div>
          </div>
        </div>

        <div className="px-4 py-2.5 border-b border-slate-200 space-y-2 shrink-0 bg-white">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 justify-between">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setTabActiva('CRONOLOGIA')}
                className={`flex-1 sm:flex-initial min-h-[38px] px-3.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  tabActiva === 'CRONOLOGIA'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Cronología ({paradasFiltradas.length})
              </button>
              <button
                type="button"
                onClick={() => setTabActiva('COMPONENTES')}
                className={`flex-1 sm:flex-initial min-h-[38px] px-3.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  tabActiva === 'COMPONENTES'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Por Ítem / Componente
              </button>
            </div>

            <div className="relative flex-1 sm:max-w-xs">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Buscar corona, llantas, zapatas, taller..."
                className="pl-9 pr-8 h-10 text-xs rounded-xl bg-slate-50 border-slate-200"
              />
              {busqueda.length > 0 && (
                <button
                  type="button"
                  onClick={() => setBusqueda('')}
                  aria-label="Limpiar búsqueda"
                  className="w-6 h-6 rounded-full hover:bg-slate-200 text-slate-500 flex items-center justify-center absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            {(['TODO', '1M', '3M', '6M'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRangoVista(r)}
                className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold transition cursor-pointer whitespace-nowrap ${
                  rangoVista === r
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {r === 'TODO' ? 'Todo' : r === '1M' ? '1 Mes' : r === '3M' ? '3 Meses' : '6 Meses'}
              </button>
            ))}
            <span className="text-slate-300">|</span>
            {(['TODOS', 'PREVENTIVO', 'RUTA', 'ACLARAR'] as const).map((tp) => {
              const cnt =
                tp === 'TODOS'
                  ? conteosFiltros.total
                  : tp === 'PREVENTIVO'
                  ? conteosFiltros.preventivos
                  : tp === 'RUTA'
                  ? conteosFiltros.ruta
                  : conteosFiltros.aclarar;
              const isAct = filtroTipo === tp;
              return (
                <button
                  key={tp}
                  type="button"
                  onClick={() => setFiltroTipo((prev) => (prev === tp && tp !== 'TODOS' ? 'TODOS' : tp))}
                  className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold transition cursor-pointer whitespace-nowrap ${
                    isAct
                      ? tp === 'ACLARAR'
                        ? 'bg-amber-600 text-white'
                        : 'bg-[#053225] text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {tp === 'TODOS'
                    ? `Todos (${cnt})`
                    : tp === 'PREVENTIVO'
                    ? `Preventivos (${cnt})`
                    : tp === 'RUTA'
                    ? `En Ruta (${cnt})`
                    : `Por aclarar (${cnt})`}
                </button>
              );
            })}
            <span className="text-slate-300">|</span>
            {(['TODOS', 'SOCIO', 'AYUDANTE', 'CHOFER'] as const).map((pg) => (
              <button
                key={pg}
                type="button"
                onClick={() => setFiltroPagador((prev) => (prev === pg && pg !== 'TODOS' ? 'TODOS' : pg))}
                className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold transition cursor-pointer whitespace-nowrap ${
                  filtroPagador === pg
                    ? 'bg-slate-800 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {pg === 'TODOS'
                  ? 'Todos pagos'
                  : pg === 'SOCIO'
                  ? `Socio (${conteosFiltros.socio})`
                  : pg === 'AYUDANTE'
                  ? `Ayudante (${conteosFiltros.ayudante})`
                  : `Chofer (${conteosFiltros.chofer})`}
              </button>
            ))}
            {hayFiltrosActivos && (
              <button
                type="button"
                onClick={limpiarTodosFiltros}
                className="min-h-[30px] px-2.5 rounded-lg text-[11px] font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
              >
                <X className="w-3 h-3" />
                <span>Limpiar filtros</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-2.5 bg-slate-50/40">
          {tabActiva === 'CRONOLOGIA' ? (
            paradasFiltradas.length === 0 ? (
              <div className="py-12 text-center space-y-3">
                <Wrench className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-sm font-semibold text-slate-700">
                  Sin registros en esta vista
                </p>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  {paradasActivasBus.length === 0
                    ? 'Aún no hay mantenimientos ni arreglos en ruta registrados para esta unidad.'
                    : `Hay ${paradasActivasBus.length} registros guardados en este bus, pero los filtros activos (${
                        filtroTipo === 'ACLARAR'
                          ? 'Por aclarar'
                          : filtroTipo === 'PREVENTIVO'
                          ? 'Preventivos'
                          : filtroTipo === 'RUTA'
                          ? 'En Ruta'
                          : 'búsqueda / período / pagador'
                      }) ocultaron las coincidencias.`}
                </p>
                {paradasActivasBus.length > 0 && hayFiltrosActivos && (
                  <Button
                    type="button"
                    onClick={limpiarTodosFiltros}
                    className="h-9 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                  >
                    Ver todos los {paradasActivasBus.length} registros
                  </Button>
                )}
              </div>
            ) : (
              paradasFiltradas.map(({ parada: p, trabajo, comparativa, esChofer }) => {
                const odo = getParadaOdometer(p);
                const kmRodados = odo > 0 && kmActual > odo ? kmActual - odo : 0;
                const pagadorLabel = esChofer
                  ? 'Chofer ($0)'
                  : p.pagador === 'AYUDANTE'
                  ? 'Ayudante en Ruta'
                  : p.socioModalidad === 'CREDITO_FIADO'
                  ? `Socio · Fiado ($${(p.socioSaldoPendiente || p.costoTotal || 0).toFixed(2)})`
                  : p.socioModalidad === 'TRANSFERENCIA_PARCIAL'
                  ? `Socio · Anticipo $${(p.socioMontoTransferido || 0).toFixed(2)} / Saldo $${(p.socioSaldoPendiente || 0).toFixed(2)}`
                  : 'Socio · Pagado';

                return (
                  <div
                    key={p.id}
                    className="p-3.5 rounded-2xl bg-white border border-slate-200 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        <h4 className="font-bold text-sm text-slate-900 leading-snug">
                          {trabajo.tituloTrabajo}
                        </h4>

                        <div className="flex items-center gap-1.5 flex-wrap text-xs text-slate-500">
                          <span className="font-medium text-slate-700">{p.fecha || '-'}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums text-slate-800 font-semibold">
                            {odo > 0 ? `${odo.toLocaleString()} km` : 'Sin odómetro'}
                          </span>
                          {kmRodados > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">
                                hace {kmRodados.toLocaleString()} km
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>{trabajo.sistemaBadge}</span>
                        </div>

                        {trabajo.chipsItems.length > 0 && (
                          <p className="text-xs text-slate-700 leading-relaxed">
                            <span className="font-semibold text-slate-500">Incluye: </span>
                            {trabajo.chipsItems.join(' · ')}
                          </p>
                        )}

                        {trabajo.subtituloTecnico && (
                          <p className="text-xs text-slate-600">{trabajo.subtituloTecnico}</p>
                        )}

                        {comparativa && (comparativa.kmDesdeAnterior !== undefined || comparativa.diasDesdeAnterior !== undefined || comparativa.alertaPrematura) && (
                          <div
                            className={`text-xs font-medium flex items-center gap-1.5 flex-wrap pt-0.5 ${
                              comparativa.alertaPrematura ? 'text-rose-700' : 'text-emerald-800'
                            }`}
                          >
                            {comparativa.alertaPrematura && (
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            )}
                            <span className="font-mono tabular-nums">
                              {comparativa.kmDesdeAnterior !== undefined && comparativa.kmDesdeAnterior > 0
                                ? `Duró +${comparativa.kmDesdeAnterior.toLocaleString()} km`
                                : 'Cambio consecutivo'}
                              {comparativa.diasDesdeAnterior !== undefined
                                ? ` (${comparativa.diasDesdeAnterior} días)`
                                : ''}
                              {comparativa.porcentajeVidaUtil !== undefined
                                ? ` · ${comparativa.porcentajeVidaUtil}% de vida útil`
                                : ''}
                            </span>
                            {comparativa.motivoAlerta && (
                              <span className="text-[11px] font-semibold">
                                — {comparativa.motivoAlerta}
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="text-right shrink-0 space-y-1">
                        <span className="text-sm sm:text-base font-bold text-slate-900 font-mono tabular-nums block">
                          ${(Number(p.costoTotal) || 0).toFixed(2)}
                        </span>
                        <span className="text-[11px] text-slate-500 block">{pagadorLabel}</span>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5 text-xs text-slate-600 min-w-0">
                        <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate font-medium">{p.taller || 'Taller Particular'}</span>
                        {p.factura && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono text-slate-500">Fac: {p.factura}</span>
                          </>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => abrirModalAclarar(p)}
                          className={`min-h-[36px] px-2.5 rounded-lg text-xs font-semibold flex items-center gap-1 transition cursor-pointer ${
                            trabajo.necesitaAclaracion
                              ? 'bg-amber-100 hover:bg-amber-200 text-amber-950'
                              : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                          }`}
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>{trabajo.necesitaAclaracion ? 'Aclarar detalle' : 'Editar detalle'}</span>
                        </button>

                        {puedeAnular && onSolicitarAnular && (
                          <button
                            type="button"
                            onClick={() => onSolicitarAnular(p)}
                            className="min-h-[36px] min-w-[36px] px-2 rounded-lg bg-slate-100 hover:bg-rose-100 text-slate-500 hover:text-rose-700 flex items-center justify-center transition cursor-pointer"
                            title="Anular registro"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 px-1">
                <p className="text-xs text-slate-600 flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-slate-400" />
                  <span>
                    {hojasComponentes.length} componentes mostrados · Zapatas separadas por rueda y costos prorrateados sin doble conteo
                  </span>
                </p>
                <button
                  type="button"
                  onClick={() => setMostrarSinMovimiento((v) => !v)}
                  className="text-xs font-semibold text-[#053225] hover:underline cursor-pointer whitespace-nowrap"
                >
                  {mostrarSinMovimiento ? 'Ocultar sin movimiento' : 'Ver todos (33 ítems)'}
                </button>
              </div>

              {hojasComponentes.length === 0 ? (
                <div className="py-10 text-center space-y-2.5">
                  <p className="text-xs text-slate-500">
                    No hay componentes que coincidan con tu búsqueda o filtro actual.
                  </p>
                  {hayFiltrosActivos && (
                    <Button
                      type="button"
                      onClick={limpiarTodosFiltros}
                      className="h-9 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                    >
                      Limpiar filtros
                    </Button>
                  )}
                </div>
              ) : (
                hojasComponentes.map((hoja) => {
                  const isExp = expandedKey === hoja.key;
                  const ult = hoja.ultimoEvento;
                  const ultKm = ult ? getParadaOdometer(ult.parada) : 0;

                  return (
                    <div
                      key={hoja.key}
                      className="rounded-2xl bg-white border border-slate-200 overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedKey(isExp ? null : hoja.key)}
                        className="w-full p-3.5 text-left flex items-center justify-between gap-3 hover:bg-slate-50/70 transition cursor-pointer"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h4 className="font-bold text-sm text-slate-900">{hoja.nombre}</h4>
                            {hoja.alertasPrematurasCount > 0 && (
                              <span className="text-xs font-semibold text-rose-700 flex items-center gap-1">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                {hoja.alertasPrematurasCount} prematuro
                              </span>
                            )}
                          </div>

                          <div className="text-xs text-slate-500 flex items-center gap-1.5 flex-wrap">
                            <span>{hoja.grupoLabel}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums font-semibold text-slate-700">
                              {hoja.eventosCount} {hoja.eventosCount === 1 ? 'vez' : 'veces'}
                            </span>
                            {ult?.parada.fecha && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>
                                  Último: {ult.parada.fecha}
                                  {ultKm > 0 ? ` (${ultKm.toLocaleString()} km)` : ''}
                                </span>
                              </>
                            )}
                            {hoja.duracionPromedioKm && hoja.duracionPromedioKm > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-emerald-800 font-semibold font-mono tabular-nums">
                                  Prom: {hoja.duracionPromedioKm.toLocaleString()} km
                                </span>
                              </>
                            )}
                          </div>

                          {hoja.key === 'COMP-LLANTAS' && hoja.eventosCount > 0 && (
                            <p className="text-xs text-slate-700 font-medium">
                              Compradas: {hoja.llantasCantidadTotal || 0} ({hoja.llantasNuevas || 0} nuevas,{' '}
                              {hoja.llantasReencauches || 0} reencauches, {hoja.llantasUsadas || 0} usadas) ·{' '}
                              {hoja.llantasServiciosMenores || 0} servicios menores (parchadas/alineación)
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-2.5 shrink-0">
                          <div className="text-right">
                            <span className="text-sm font-bold text-slate-900 font-mono tabular-nums block">
                              ${hoja.costoTotalProrrateado.toFixed(2)}
                            </span>
                            {hoja.intervaloOficialKm && (
                              <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                                Meta {hoja.intervaloOficialKm.toLocaleString()} km
                              </span>
                            )}
                          </div>
                          {isExp ? (
                            <ChevronUp className="w-4 h-4 text-slate-400" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-slate-400" />
                          )}
                        </div>
                      </button>

                      {isExp && (
                        <div className="px-3.5 pb-3.5 pt-2 border-t border-slate-100 bg-slate-50/60 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-600">
                              Línea de tiempo del componente
                            </span>
                            {hoja.eventosCount > 0 && (
                              <button
                                type="button"
                                onClick={() => handleDescargarPdfItem(hoja)}
                                className="min-h-[34px] px-2.5 rounded-lg bg-[#053225] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                              >
                                <FileDown className="w-3.5 h-3.5" />
                                <span>PDF de este ítem</span>
                              </button>
                            )}
                          </div>

                          {hoja.eventos.length === 0 ? (
                            <p className="text-xs text-slate-500 py-2">
                              Sin registros en el período seleccionado.
                            </p>
                          ) : (
                            <div className="space-y-1.5">
                              {hoja.eventos.map((ev) => {
                                const km = getParadaOdometer(ev.parada);
                                return (
                                  <div
                                    key={`${hoja.key}-${ev.parada.id}`}
                                    className="p-2.5 rounded-xl bg-white border border-slate-200 flex items-center justify-between gap-2 text-xs"
                                  >
                                    <div className="min-w-0 space-y-0.5">
                                      <p className="font-semibold text-slate-900 truncate">
                                        {ev.trabajo.tituloTrabajo}
                                      </p>
                                      <p className="text-slate-500 flex items-center gap-1.5 flex-wrap">
                                        <span>{ev.parada.fecha}</span>
                                        <span aria-hidden="true">·</span>
                                        <span className="font-mono tabular-nums">
                                          {km > 0 ? `${km.toLocaleString()} km` : 'Sin Km'}
                                        </span>
                                        {ev.comparativa?.kmDesdeAnterior !== undefined &&
                                          ev.comparativa.kmDesdeAnterior > 0 && (
                                            <>
                                              <span aria-hidden="true">·</span>
                                              <span
                                                className={`font-mono tabular-nums font-semibold ${
                                                  ev.comparativa.alertaPrematura
                                                    ? 'text-rose-700'
                                                    : 'text-emerald-800'
                                                }`}
                                              >
                                                Duró +{ev.comparativa.kmDesdeAnterior.toLocaleString()} km
                                                {ev.comparativa.diasDesdeAnterior !== undefined
                                                  ? ` (${ev.comparativa.diasDesdeAnterior} d)`
                                                  : ''}
                                              </span>
                                            </>
                                          )}
                                        <span aria-hidden="true">·</span>
                                        <span>{ev.parada.taller || 'Taller Particular'}</span>
                                      </p>
                                    </div>
                                    <div className="text-right shrink-0">
                                      <span className="font-bold text-slate-900 font-mono tabular-nums block">
                                        ${ev.costoAsignado.toFixed(2)}
                                      </span>
                                      {ev.esFacturaCompartida && (
                                        <span className="text-[10px] text-slate-400">
                                          de ${(Number(ev.parada.costoTotal) || 0).toFixed(2)}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>

        <div className="px-4 py-3 border-t border-slate-200 bg-white flex items-center justify-between gap-2 shrink-0">
          <span className="text-xs text-slate-500 hidden sm:inline">
            Socio: ${resumenVista.pagadoSocio.toFixed(2)} · Fiado: ${resumenVista.porPagarSocio.toFixed(2)} · Ayudante: ${resumenVista.pagadoAyudante.toFixed(2)}
          </span>
          <Button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto min-h-[44px] px-6 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs cursor-pointer"
          >
            Cerrar Historial
          </Button>
        </div>
      </div>

      {paradaEditando && (
        <div className="fixed inset-0 z-[60] bg-slate-950/70 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white rounded-t-3xl sm:rounded-3xl border border-slate-200 w-full max-w-lg max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h4 className="font-bold text-sm text-slate-900">Aclarar detalle del mantenimiento</h4>
                <p className="text-xs text-slate-500">
                  {paradaEditando.fecha} · Monto contable intacto: ${(Number(paradaEditando.costoTotal) || 0).toFixed(2)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setParadaEditando(null)}
                className="min-h-[38px] min-w-[38px] rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  ¿Qué trabajo se realizó? (lenguaje claro)
                </label>
                <Input
                  value={editDetalle}
                  onChange={(e) => setEditDetalle(e.target.value)}
                  placeholder="Ej: Cambio de aceite de corona y revisión de raches"
                  className="h-10 text-xs"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Odómetro (km)
                  </label>
                  <Input
                    type="number"
                    value={editOdometro}
                    onChange={(e) => setEditOdometro(e.target.value)}
                    placeholder="Ej: 894947"
                    className="h-10 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Taller / Proveedor
                  </label>
                  <Input
                    value={editTaller}
                    onChange={(e) => setEditTaller(e.target.value)}
                    placeholder="Nombre taller"
                    className="h-10 text-xs"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Factura / Nota
                  </label>
                  <Input
                    value={editFactura}
                    onChange={(e) => setEditFactura(e.target.value)}
                    placeholder="Opcional"
                    className="h-10 text-xs font-mono"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-700">
                    Ítems cubiertos ({editCodigos.length} seleccionados)
                  </label>
                  <Input
                    value={editBusquedaCodigo}
                    onChange={(e) => setEditBusquedaCodigo(e.target.value)}
                    placeholder="Filtrar ítem..."
                    className="h-8 text-xs w-40"
                  />
                </div>
                <div className="max-h-36 overflow-y-auto p-2 rounded-xl border border-slate-200 bg-slate-50 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {CATALOGO_MAESTRO_HINO_AK.filter((it) => {
                    const q = editBusquedaCodigo.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      it.nombre.toLowerCase().includes(q) ||
                      getShortCatalogName(it.codigo).toLowerCase().includes(q)
                    );
                  }).map((it) => {
                    const active = editCodigos.includes(it.codigo);
                    return (
                      <button
                        key={it.codigo}
                        type="button"
                        onClick={() => toggleCodigoEdit(it.codigo)}
                        className={`min-h-[36px] px-2.5 py-1.5 rounded-lg text-left text-xs font-medium flex items-center gap-1.5 transition cursor-pointer ${
                          active
                            ? 'bg-[#053225] text-white'
                            : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <Check className={`w-3.5 h-3.5 shrink-0 ${active ? 'opacity-100' : 'opacity-20'}`} />
                        <span className="truncate">{getShortCatalogName(it.codigo)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
                <label className="flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editIncluyeLlantas}
                    onChange={(e) => setEditIncluyeLlantas(e.target.checked)}
                    className="w-4 h-4 accent-[#053225]"
                  />
                  <span>Incluye compra o cambio de llantas</span>
                </label>

                {editIncluyeLlantas && (
                  <div className="grid grid-cols-3 gap-2 pt-1">
                    <div>
                      <label className="text-[11px] text-slate-600 block mb-1">Cantidad</label>
                      <Input
                        type="number"
                        min={1}
                        max={12}
                        value={editLlantaCantidad}
                        onChange={(e) => setEditLlantaCantidad(e.target.value)}
                        className="h-9 text-xs font-mono bg-white"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-600 block mb-1">Tipo</label>
                      <select
                        value={editLlantaCondicion}
                        onChange={(e) =>
                          setEditLlantaCondicion(e.target.value as 'NUEVA' | 'REENCAUCHE' | 'USADA')
                        }
                        className="w-full h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium"
                      >
                        <option value="NUEVA">Nueva</option>
                        <option value="REENCAUCHE">Reencauche</option>
                        <option value="USADA">Usada</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-600 block mb-1">Eje</label>
                      <select
                        value={editLlantaEje}
                        onChange={(e) =>
                          setEditLlantaEje(e.target.value as 'DELANTERO' | 'POSTERIOR' | 'AMBOS')
                        }
                        className="w-full h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium"
                      >
                        <option value="POSTERIOR">Posterior</option>
                        <option value="DELANTERO">Delantero</option>
                        <option value="AMBOS">Ambos</option>
                      </select>
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Observaciones técnicas / Marca de repuesto
                </label>
                <Input
                  value={editNotas}
                  onChange={(e) => setEditNotas(e.target.value)}
                  placeholder="Ej: Marca Yokohama / Garantía 30 días"
                  className="h-10 text-xs"
                />
              </div>
            </div>

            <div className="px-4 py-3 border-t border-slate-200 flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setParadaEditando(null)}
                className="min-h-[42px] rounded-xl text-xs font-semibold cursor-pointer"
              >
                Cancelar
              </Button>
              <Button
                type="button"
                disabled={guardandoDetalle}
                onClick={() => void handleGuardarAclaracion()}
                className="min-h-[42px] rounded-xl bg-[#053225] hover:bg-[#074734] text-white text-xs font-bold cursor-pointer"
              >
                {guardandoDetalle ? 'Guardando...' : 'Guardar Aclaración'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
