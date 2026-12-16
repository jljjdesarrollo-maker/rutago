'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { type FrecuenciaEstado, type VTSession, loadPromoConfig, calcularEstadoTiempoVenta, type EstadoTiempoVenta } from './types-boletos';
import { getTarifa, TARIFA_MINIMA, getParadasByRutaAndTipo, matchRuta, type TipoPasajero,
         getZonaParada, isParadaPrincipal, ZONA_COLORS, type ZonaColor, PARADA_ZONA } from '@/lib/tarifas-data';
import { getActiveBusId } from '@/lib/fleet-storage';
import { getEcuadorDateString } from '@/lib/date-helpers';
import { saveVenta, saveVentasBatch, getVentasByFrecuencia, type VentaLocal } from '@/lib/indexeddb';
import { isBluetoothAvailable, getPrinterDevice, printTicket } from '@/lib/printer';
import { generateTicketBytes } from '@/lib/ticket-escpos';
import { type ConnectionInfo } from '@/hooks/use-connection';
import { Check, User, UserRound, Printer, Bluetooth, Clock, AlertTriangle, ArrowRight, Building2, CheckCircle2, Plus, X } from 'lucide-react';
import {
  getOficinasEfectivoPorRuta,
  formatParadaOficina,
  isVentaOficina,
  getOficinaIdFromVenta,
  getBoletosCountFromVenta,
  type OficinaConfig,
  type OficinaId,
} from '@/lib/oficinas-venta-helper';
import { usePrinterStatus } from '@/hooks/use-printer-status';

interface Props {
  session: VTSession;
  estado: FrecuenciaEstado;
  connection: ConnectionInfo;
  onClose: () => void;
  ganadorPosicion?: number | null;
}

// ─── Helpers for paradas frecuentes (localStorage) ───
function getParadasFrecCount(vtCode: string): Record<string, number> {
  try {
    const raw = localStorage.getItem(`rg_paradas_freq_${vtCode}`);
    return raw ? JSON.parse(raw) : {};
  } catch { return {}; }
}

function incrementParadaFrec(vtCode: string, parada: string) {
  try {
    const counts = getParadasFrecCount(vtCode);
    counts[parada] = (counts[parada] || 0) + 1;
    localStorage.setItem(`rg_paradas_freq_${vtCode}`, JSON.stringify(counts));
  } catch { /* ignore */ }
}

export function TicketScreen({ session, estado, connection, onClose, ganadorPosicion }: Props) {
  const [parada, setParada] = useState('');
  const [cobrado, setCobrado] = useState('');
  const [pasajeroTipo, setPasajeroTipo] = useState<TipoPasajero>('normal');
  const montoInputRef = useRef<HTMLInputElement>(null);
  const submitLockRef = useRef(false); // Anti double-tap + double viaje gratis
  const [lastSale, setLastSale] = useState<{
    parada: string;
    monto: number;
    tipo: string;
    cantidad?: number;
    vuelto?: number;
    billete?: number;
  } | null>(null);
  const [ventasHoy, setVentasHoy] = useState(0);
  const [totalHoy, setTotalHoy] = useState(0);
  const [esViajeGratis, setEsViajeGratis] = useState(false);
  const [contadorVentasFrecuencia, setContadorVentasFrecuencia] = useState(0);
  const [tab, setTab] = useState<'principal' | 'intermedia' | 'oficina'>('principal');
  const [oficinaRegistros, setOficinaRegistros] = useState<Array<{ id: string; oficinaId: OficinaId; hora: string; boletos: number; esAdicional: boolean }>>([]);
  const [oficinaModal, setOficinaModal] = useState<{ oficina: OficinaConfig; esAdicional: boolean } | null>(null);
  const [confirmAdicionalOficina, setConfirmAdicionalOficina] = useState<{ oficina: OficinaConfig; registros: Array<{ id: string; oficinaId: OficinaId; hora: string; boletos: number; esAdicional: boolean }> } | null>(null);
  const [oficinaMonto, setOficinaMonto] = useState('');
  const [oficinaBoletos, setOficinaBoletos] = useState('');
  const [cantidad, setCantidad] = useState(1);
  const [billetePendiente, setBilletePendiente] = useState<number | null>(null);
  const printer = usePrinterStatus();

  // ─── Control de Tiempo Prudencial de Venta (85/90 min corta, 135/140 min extendida) ───
  const [tiempoEstado, setTiempoEstado] = useState<EstadoTiempoVenta>(() =>
    calcularEstadoTiempoVenta(estado.hora, estado.ruta, session.fecha, undefined, estado.esPernoctaRetorno)
  );

  useEffect(() => {
    const update = () => {
      setTiempoEstado(calcularEstadoTiempoVenta(estado.hora, estado.ruta, session.fecha, undefined, estado.esPernoctaRetorno));
    };
    update();
    const interval = setInterval(update, 15000); // evaluar cada 15 segundos
    return () => clearInterval(interval);
  }, [estado.hora, estado.ruta, session.fecha, estado.esPernoctaRetorno]);

  // ─── Autocomplete paradas ───
  const PARADAS_NOMBRES = Object.keys(PARADA_ZONA);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const suggestionsRef = useRef<HTMLDivElement>(null);

  // Cerrar sugerencias al tocar fuera
  useEffect(() => {
    if (!showSuggestions) return;
    const handler = (e: TouchEvent | MouseEvent) => {
      if (suggestionsRef.current && !suggestionsRef.current.contains(e.target as Node)) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handler);
    document.addEventListener('touchstart', handler);
    return () => {
      document.removeEventListener('mousedown', handler);
      document.removeEventListener('touchstart', handler);
    };
  }, [showSuggestions]);

  const tipo = estado.direccion as 'ida' | 'vuelta';
  const ruta = estado.ruta;
  const rutaMatched = matchRuta(ruta);
  const allParadas = getParadasByRutaAndTipo(rutaMatched, tipo);
  const oficinasRuta = getOficinasEfectivoPorRuta(rutaMatched, tipo);
  const tarifaAuto = parada ? getTarifa(rutaMatched, parada, tipo, pasajeroTipo) : 0;

  // ─── Separar paradas principales de intermedias ───
  const principales = allParadas.filter(p => isParadaPrincipal(p.parada));
  const intermedias = allParadas.filter(p => !isParadaPrincipal(p.parada));

  // ─── Paradas frecuentes: top 3 por uso (solo principales) ───
  const frecCounts = getParadasFrecCount(session.vtCode);
  const frecuentes = [...principales]
    .sort((a, b) => (frecCounts[b.parada] || 0) - (frecCounts[a.parada] || 0))
    .slice(0, 3);
  const hasFrecuentes = frecCounts && Object.values(frecCounts).some(c => c > 0);

  // Fase 4: 1 sola lectura indexada al montar o refrescar (elimina doble consulta en apertura)
  const loadStats = useCallback(async () => {
    try {
      const ventas = await getVentasByFrecuencia(estado.estadoId);
      const ventasRuta = ventas.filter(v => !isVentaOficina(v));
      const oficinasRegs = ventas
        .filter(isVentaOficina)
        .map(v => {
          const ofId = getOficinaIdFromVenta(v);
          if (!ofId) return null;
          return {
            id: v.id,
            oficinaId: ofId,
            hora: v.hora || '',
            boletos: getBoletosCountFromVenta(v),
            esAdicional: (v.parada || '').toLowerCase().includes('adicional'),
          };
        })
        .filter((x): x is { id: string; oficinaId: OficinaId; hora: string; boletos: number; esAdicional: boolean } => x !== null);
      setOficinaRegistros(oficinasRegs);
      setVentasHoy(ventas.length);
      setTotalHoy(ventas.reduce((sum, v) => sum + v.cobrado, 0));
      setContadorVentasFrecuencia(ventasRuta.length);
    } catch { /* ignore */ }
  }, [estado.estadoId]);

  useEffect(() => { loadStats(); }, [loadStats]);

  const handleQuickSelect = (paradaName: string, normal: number, media: number) => {
    setParada(paradaName);
    const tarifa = pasajeroTipo === 'media' ? media : normal;
    setCobrado(tarifa.toString());
    setBilletePendiente(null);
  };

  const handleParadaManualChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setParada(val);

    // Autocomplete: filtrar paradas mientras escribe
    if (val.trim().length >= 2) {
      const query = val.trim().toLowerCase();
      const filtered = PARADAS_NOMBRES.filter(n =>
        n.toLowerCase().includes(query)
      ).slice(0, 5);
      setSuggestions(filtered);
      setShowSuggestions(filtered.length > 0);
    } else {
      setShowSuggestions(false);
      setSuggestions([]);
    }

    const isKnownParada = allParadas.find(p => p.parada.toLowerCase() === val.toLowerCase());
    if (!isKnownParada) {
      setCobrado('');
      if (val.trim().length > 2) {
        setTimeout(() => montoInputRef.current?.focus(), 100);
      }
    }
  };

  const handleSuggestionSelect = (name: string) => {
    setParada(name);
    setShowSuggestions(false);
    setSuggestions([]);
    // El autocompletado es para paradas NO registradas en intermedios
    // Siempre dejar el precio vacío para que el ayudante ingrese el valor
    setCobrado('');
    setTimeout(() => montoInputRef.current?.focus(), 100);
  };

  const handleTipoChange = (nuevoTipo: TipoPasajero) => {
    setPasajeroTipo(nuevoTipo);
    if (parada) {
      const pData = allParadas.find(p => p.parada === parada);
      if (pData) {
        const tarifa = nuevoTipo === 'media' ? pData.media : pData.normal;
        setCobrado(tarifa.toString());
      }
    }
  };

  const handleVenta = async () => {
    if (submitLockRef.current) return; // Anti double-tap
    if (!parada.trim() || !cobrado.trim()) return;
    const cobradoNum = parseFloat(cobrado) || 0;
    if (cobradoNum <= 0) return; // No permitir ventas de $0

    submitLockRef.current = true;
    try {
    // ─── Viaje Gratis: check if this passenger is the winner ───
    const busId = getActiveBusId();
    const promoConfig = loadPromoConfig(busId);
    // Optimistic increment to prevent double viaje gratis
    const nuevaPosicion = contadorVentasFrecuencia + 1;
    const esGanador = cantidad === 1 && promoConfig.activa && ganadorPosicion != null && nuevaPosicion === ganadorPosicion;
    const cantidadEfectiva = esGanador ? 1 : cantidad; // Viaje gratis siempre es 1

    if (esGanador) {
      setEsViajeGratis(true);
    }

    const now = new Date();
    const fechaCal = getEcuadorDateString(now);
    const fechaOperacion = session.fecha || fechaCal;
    const diaTurno = fechaCal > fechaOperacion ? 2 : 1;
    const hora = now.toTimeString().slice(0, 5);
    const fechaEmisionStr = now.toISOString();

    const totalTransaccion = cobradoNum * cantidadEfectiva;
    const vueltoPendienteEfectivo =
      !esGanador && billetePendiente && billetePendiente > totalTransaccion
        ? parseFloat((billetePendiente - totalTransaccion).toFixed(2))
        : undefined;
    const billeteRecibidoEfectivo = vueltoPendienteEfectivo ? billetePendiente! : undefined;

    // ─── Fase 4: Crear N registros y guardarlos en 1 sola transacción atómica (saveVentasBatch) ───
    const baseId = Date.now();
    const nuevasVentas: VentaLocal[] = [];
    for (let i = 0; i < cantidadEfectiva; i++) {
      nuevasVentas.push({
        id: `local_${baseId}_${i}_${Math.random().toString(36).slice(2, 8)}`,
        fecha: fechaOperacion,
        fechaOperacion,
        diaTurno,
        vtCode: session.vtCode,
        frecuenciaId: estado.id,
        frecuenciaNombre: estado.nombre,
        estadoId: estado.estadoId,
        ruta: rutaMatched,
        parada: parada.trim(),
        tipo,
        pasajeroTipo,
        tarifaOficial: tarifaAuto || cobradoNum,
        cobrado: esGanador ? 0 : cobradoNum,
        ...(i === 0 && billeteRecibidoEfectivo ? { billeteRecibido: billeteRecibidoEfectivo, vueltoPendiente: vueltoPendienteEfectivo } : {}),
        hora,
        fechaEmision: fechaEmisionStr,
        createdAt: fechaEmisionStr,
        ayudanteId: session.ayudanteId,
        ayudanteNombre: session.ayudanteNombre,
        busId: session.busId,
        numeroDisco: session.numeroDisco,
        syncStatus: 'pending' as const,
      });
    }
    await saveVentasBatch(nuevasVentas);
    incrementParadaFrec(session.vtCode, parada.trim());

    // ─── Imprimir boleto (no bloquea la venta, sin await import repetitivo) ───
    const imprimirBoleto = async () => {
      try {
        if (!isBluetoothAvailable()) return;
        const device = await getPrinterDevice();
        if (!device) return;
        const dateParts = fechaOperacion.split('-');
        const fechaImp = dateParts.length === 3 ? `${dateParts[2]}/${dateParts[1]}/${dateParts[0]}` : fechaOperacion;
        const bytes = generateTicketBytes({
          ruta: rutaMatched,
          horaFrecuencia: estado.hora,
          fecha: fechaImp,
          hora: hora,
          ayudanteNombre: session.ayudanteNombre,
          destino: parada.trim(),
          tipoPasajero: pasajeroTipo === 'normal' ? 'Entero' : 'Media',
          tarifa: cobradoNum,
          cantidad: cantidadEfectiva,
          boletoNum: contadorVentasFrecuencia + 1,
          esViajeGratis: esGanador,
          tarifaOriginal: esGanador ? tarifaAuto || cobradoNum : undefined,
          billeteRecibido: billeteRecibidoEfectivo,
          vueltoPendiente: vueltoPendienteEfectivo,
          textoPublicidad: promoConfig.textoPublicidad || 'Quieres RutaGo? 0997149000',
        });
        await printTicket(device, bytes);
      } catch (e) {
        console.error('Error imprimiendo boleto:', e);
      }
    };
    imprimirBoleto();

    if (esGanador) {
      if (promoConfig.sonidoGanador) {
        try {
          const audio = new Audio('/audio/ganador.mp3');
          audio.volume = 1.0;
          audio.play().catch(() => {});
        } catch { /* ignore audio errors */ }
      }
      setLastSale({ parada: parada.trim(), monto: 0, tipo: 'VIAJE GRATIS!' });
      setTimeout(() => setEsViajeGratis(false), 3000);
    } else {
      setLastSale({
        parada: parada.trim(),
        monto: cobradoNum * cantidadEfectiva,
        tipo: pasajeroTipo === 'normal' ? 'ENTERO' : 'MEDIA',
        cantidad: cantidadEfectiva,
        vuelto: vueltoPendienteEfectivo,
        billete: billeteRecibidoEfectivo,
      });
    }
    // Fase 4: Actualización optimista instantánea (0 ms) de cabecera y contador de frecuencia
    const montoCobradoEfectivo = esGanador ? 0 : cobradoNum * cantidadEfectiva;
    setVentasHoy(prev => prev + cantidadEfectiva);
    setTotalHoy(prev => prev + montoCobradoEfectivo);
    setContadorVentasFrecuencia(prev => prev + cantidadEfectiva);
    setParada('');
    setCobrado('');
    setCantidad(1);
    setBilletePendiente(null);
    setTimeout(() => setLastSale(null), esGanador ? 2500 : 1200);
    } finally {
      setTimeout(() => { submitLockRef.current = false; }, 400); // Cooldown 400ms
    }
  };

  const openOficinaModal = (oficina: OficinaConfig, esAdicional: boolean) => {
    if (tiempoEstado.bloqueado) return;
    setOficinaMonto('');
    setOficinaBoletos('');
    setOficinaModal({ oficina, esAdicional });
  };

  const handleTapOficinaCard = (oficina: OficinaConfig) => {
    if (tiempoEstado.bloqueado) return;
    const regs = oficinaRegistros.filter(r => r.oficinaId === oficina.id);
    if (regs.length > 0) {
      setConfirmAdicionalOficina({ oficina, registros: regs });
    } else {
      openOficinaModal(oficina, false);
    }
  };

  const handleRegistrarOficina = async () => {
    if (submitLockRef.current || tiempoEstado.bloqueado || !oficinaModal) return;
    const montoNum = parseFloat(oficinaMonto) || 0;
    if (montoNum <= 0) return;

    submitLockRef.current = true;
    try {
      const boletosParsed = parseInt(oficinaBoletos, 10);
      const boletosNum = !isNaN(boletosParsed) && boletosParsed > 0 ? boletosParsed : 1;
      const now = new Date();
      const fechaCal = getEcuadorDateString(now);
      const fechaOperacion = session.fecha || fechaCal;
      const diaTurno = fechaCal > fechaOperacion ? 2 : 1;
      const hora = now.toTimeString().slice(0, 5);
      const fechaEmisionStr = now.toISOString();
      const paradaLabel = formatParadaOficina(oficinaModal.oficina, boletosNum, oficinaModal.esAdicional);
      const ventaId = `local_${Date.now()}_of_${Math.random().toString(36).slice(2, 8)}`;

      const nuevaVenta: VentaLocal = {
        id: ventaId,
        fecha: fechaOperacion,
        fechaOperacion,
        diaTurno,
        vtCode: session.vtCode,
        frecuenciaId: estado.id,
        frecuenciaNombre: estado.nombre,
        estadoId: estado.estadoId,
        ruta: rutaMatched,
        parada: paradaLabel,
        tipo,
        pasajeroTipo: 'oficina',
        tarifaOficial: montoNum,
        cobrado: montoNum,
        hora,
        fechaEmision: fechaEmisionStr,
        createdAt: fechaEmisionStr,
        ayudanteId: session.ayudanteId,
        ayudanteNombre: session.ayudanteNombre,
        busId: session.busId,
        numeroDisco: session.numeroDisco,
        syncStatus: 'pending',
      };

      await saveVentasBatch([nuevaVenta]);
      setOficinaRegistros(prev => [
        ...prev,
        {
          id: ventaId,
          oficinaId: oficinaModal.oficina.id,
          hora,
          boletos: boletosNum,
          esAdicional: oficinaModal.esAdicional,
        },
      ]);
      setVentasHoy(prev => prev + 1);
      setTotalHoy(prev => prev + montoNum);
      setLastSale({
        parada: paradaLabel,
        monto: montoNum,
        tipo: 'OFICINA EFECTIVO',
        cantidad: boletosNum,
      });
      setOficinaModal(null);
      setOficinaMonto('');
      setOficinaBoletos('');
      setTimeout(() => setLastSale(null), 2000);
    } finally {
      setTimeout(() => { submitLockRef.current = false; }, 400);
    }
  };

  const direccionLabel = tipo === 'ida' ? 'IDA' : 'VUELTA';
  const direccionColor = tipo === 'ida' ? 'bg-[#912D26]' : 'bg-[#3A3A3A]';

  // ─── Botón de parada compacto para cuadrícula 3 columnas ───
  const ParadaGridBtn = ({ p }: { p: { parada: string; normal: number; media: number } }) => {
    const isSelected = parada === p.parada;
    const precio = pasajeroTipo === 'media' ? p.media : p.normal;
    const zona = getZonaParada(p.parada);
    const colors = ZONA_COLORS[zona];
    const isIntermedia = !isParadaPrincipal(p.parada);

    return (
      <button
        onClick={() => handleQuickSelect(p.parada, p.normal, p.media)}
        className={`rounded-xl text-left transition-all active:scale-95 px-2 py-2 min-h-[52px] flex flex-col justify-center ${
          isSelected
            ? `${colors.bgSelected} text-white shadow-lg ring-2 ring-white/50`
            : `${colors.bg} ${colors.text} ${colors.border} border shadow-sm`
        }`}
      >
        <div className="text-[11px] font-bold leading-tight truncate">
          {isIntermedia ? p.parada.replace('→', '→') : p.parada}
        </div>
        <div className={`font-black text-sm mt-0.5 ${isSelected ? 'text-white/90' : colors.price}`}>
          ${precio.toFixed(2)}
        </div>
      </button>
    );
  };

  const cobradoNum = cobrado ? parseFloat(cobrado) : 0;
  const totalCobrado = cobradoNum * cantidad;
  const canRegister = !tiempoEstado.bloqueado && Boolean(parada.trim() && cobrado.trim() && cobradoNum > 0);

  return (
    <div className="flex flex-col h-[100dvh] bg-gray-50">
      {/* Barra de conexión — internet + impresora */}
      <div className="bg-white border-b border-gray-100 px-3 py-1.5 flex items-center justify-between">
        <div className={`flex items-center gap-1.5 text-[10px] font-semibold ${connection.color}`}>
          <span>{connection.icon}</span>
          <span>{connection.label}</span>
          {connection.pendingCount > 0 && (
            <span className="bg-[#912D26]/10 text-[#912D26] px-1.5 py-0.5 rounded-full text-[9px] font-bold">{connection.pendingCount}</span>
          )}
        </div>
        {printer.status === 'connected' ? (
          <div className="flex items-center gap-1 text-[10px] font-semibold text-green-600">
            <Printer className="w-3 h-3" />
            <span>{printer.name.length > 14 ? printer.name.slice(0, 12) + '...' : printer.name}</span>
            <span className="text-green-500">✓</span>
          </div>
        ) : printer.status === 'unavailable' ? (
          <div className="flex items-center gap-1 text-[10px] text-gray-400">
            <Printer className="w-3 h-3" />
            <span>BT off</span>
          </div>
        ) : (
          <button onClick={printer.connect} className="flex items-center gap-1 text-[10px] font-semibold text-[#912D26] active:opacity-70 transition-opacity">
            <Bluetooth className="w-3 h-3" />
            <span>Conectar 🖨</span>
          </button>
        )}
      </div>

      {/* Header compacto */}
      <div className={`${direccionColor} text-white px-3 py-2`}>
        <div className="flex items-center justify-between">
          <button onClick={onClose} className="p-1 -ml-1">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
          </button>
          <div className="flex-1 text-center">
            <div className="text-sm font-bold leading-tight flex items-center justify-center gap-1.5">
              <span>{estado.hora} · {rutaMatched}</span>{tiempoEstado.minutosTranscurridos > 0 && <span className="text-[9px] font-mono bg-black/20 px-1 py-0.5 rounded text-white/90" title="Minutos transcurridos desde la hora programada de salida">{tiempoEstado.minutosTranscurridos}m</span>}
              {tiempoEstado.esPernocta && (
                <span className="bg-amber-400 text-amber-950 text-[9px] font-black px-1.5 py-0.2 rounded uppercase">Día 2</span>
              )}
            </div>
            <div className="inline-block px-2 py-0.5 rounded-full bg-white/20 text-[9px] font-bold uppercase">{direccionLabel}</div>
          </div>
          <div className="text-right bg-black/25 px-2.5 py-1 rounded-xl border border-white/10 shrink-0">
            <div className="text-[10px] font-black uppercase text-emerald-300">En venta</div>
            <div className="text-[9px] font-bold text-white/80">Arqueo ciego</div>
          </div>
        </div>
      </div>

      {/* ENTERO / MEDIA toggle + CANTIDAD (solo en venta en ruta) */}
      {tab !== 'oficina' && (
      <div className="bg-white border-b border-gray-100 px-3 py-2 space-y-2">
        <div className="flex gap-2">
          <button
            onClick={() => handleTipoChange('normal')}
            className={`flex-1 py-2 rounded-xl flex items-center justify-center gap-1.5 font-bold text-sm transition-all active:scale-95 ${
              pasajeroTipo === 'normal'
                ? 'bg-[#912D26] text-white shadow-lg shadow-red-200'
                : 'bg-gray-100 text-[#3A3A3A]'
            }`}
          >
            <User className="w-4 h-4" /> ENTERO
          </button>
          <button
            onClick={() => handleTipoChange('media')}
            className={`flex-1 py-2 rounded-xl flex items-center justify-center gap-1.5 font-bold text-sm transition-all active:scale-95 ${
              pasajeroTipo === 'media'
                ? 'bg-[#912D26] text-white shadow-lg shadow-red-200'
                : 'bg-gray-100 text-[#3A3A3A]'
            }`}
          >
            <UserRound className="w-4 h-4" /> MEDIA
          </button>
        </div>
        {/* Selector de cantidad: [1] [2] [3] [4] */}
        <div className="flex gap-1.5">
          {[1, 2, 3, 4].map(n => (
            <button
              key={n}
              onClick={() => setCantidad(n)}
              className={`flex-1 py-1.5 rounded-lg font-black text-sm transition-all active:scale-95 ${
                cantidad === n
                  ? 'bg-[#912D26] text-white shadow-md'
                  : 'bg-gray-100 text-[#3A3A3A]'
              }`}
            >
              {n === 1 ? '1' : n}
            </button>
          ))}
        </div>
      </div>
      )}

      {/* ─── PESTAÑAS: PRINCIPAL / INTERMEDIA / OFICINA ─── */}
      <div className="flex bg-white border-b border-gray-100">
        <button
          onClick={() => setTab('principal')}
          className={`flex-1 py-2 text-xs font-bold uppercase tracking-wider transition-all border-b-2 ${
            tab === 'principal'
              ? 'border-[#912D26] text-[#912D26]'
              : 'border-transparent text-gray-400'
          }`}
        >
          Paradas ({principales.length})
        </button>
        <button
          onClick={() => setTab('intermedia')}
          className={`flex-1 py-2 text-xs font-bold uppercase tracking-wider transition-all border-b-2 ${
            tab === 'intermedia'
              ? 'border-[#912D26] text-[#912D26]'
              : 'border-transparent text-gray-400'
          }`}
        >
          Intermedios ({intermedias.length})
        </button>
        {oficinasRuta.length > 0 && (
          <button
            onClick={() => setTab('oficina')}
            className={`flex-1 py-2 text-xs font-bold uppercase tracking-wider transition-all border-b-2 flex items-center justify-center gap-1 ${
              tab === 'oficina'
                ? 'border-emerald-700 text-emerald-800 bg-emerald-50/40'
                : 'border-transparent text-gray-500'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            <span>Oficina ({oficinaRegistros.length}/{oficinasRuta.length})</span>
          </button>
        )}
      </div>

      {/* ─── ZONA SCROLLEABLE: Cuadrícula de paradas ─── */}
      <div className="flex-1 overflow-y-auto px-2 py-2">
        {/* Flash de confirmación normal */}
        {lastSale && lastSale.tipo !== 'VIAJE GRATIS!' && (
          <div className="bg-green-500 text-white rounded-xl px-3 py-2 flex items-center justify-between gap-2 mb-2 animate-pulse">
            <div className="flex items-center gap-2 min-w-0">
              <Check className="w-4 h-4 flex-shrink-0" />
              <div className="text-xs font-bold truncate">
                {lastSale.tipo === 'OFICINA EFECTIVO'
                  ? `✓ ${lastSale.parada} — Efectivo de oficina registrado`
                  : `✓ ${lastSale.parada}${lastSale.cantidad && lastSale.cantidad > 1 ? ` x${lastSale.cantidad}` : ''} — Boleto registrado (${lastSale.tipo})`}
              </div>
            </div>
            {lastSale.vuelto !== undefined && lastSale.vuelto > 0 && (
              <div className="bg-amber-400 text-amber-950 px-2 py-0.5 rounded text-[11px] font-black tracking-tight whitespace-nowrap shadow-sm">
                VUELTO: ${lastSale.vuelto.toFixed(2)}
              </div>
            )}
          </div>
        )}

        {/* Flash de VIAJE GRATIS */}
        {lastSale && lastSale.tipo === 'VIAJE GRATIS!' && esViajeGratis && (
          <div className="bg-gradient-to-r from-green-500 via-emerald-400 to-green-500 text-white rounded-xl px-3 py-3 flex flex-col items-center gap-1 mb-2 animate-bounce shadow-lg shadow-green-300">
            <div className="text-lg font-black">🎉 VIAJE GRATIS 🎉</div>
            <div className="text-xs font-bold">{lastSale.parada}</div>
          </div>
        )}

        {/* ═══ TAB PRINCIPAL ═══ */}
        {tab === 'principal' && (
          <div className="space-y-2">
            {/* Frecuentes: 3 columnas, 1 fila */}
            {hasFrecuentes && (
              <div>
                <div className="flex items-center gap-1 mb-1">
                  <div className="w-1.5 h-1.5 rounded-full bg-[#912D26]" />
                  <span className="text-[9px] font-bold text-gray-400 uppercase tracking-wider">Frecuentes</span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {frecuentes.map(p => (
                    <ParadaGridBtn key={`f-${p.parada}`} p={p} />
                  ))}
                </div>
              </div>
            )}

            {/* Todas las principales: cuadrícula 3 columnas con colores de zona */}
            <div>
              <div className="flex items-center gap-1 mb-1">
                <div className="w-1.5 h-1.5 rounded-full bg-green-500" />
                <div className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                <div className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                <span className="text-[9px] font-bold text-gray-400 uppercase tracking-wider ml-0.5">Por zona</span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {principales.map(p => (
                  <ParadaGridBtn key={p.parada} p={p} />
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ═══ TAB INTERMEDIA ═══ */}
        {tab === 'intermedia' && (
          <div>
            <div className="flex items-center gap-1 mb-1">
              <div className="w-1.5 h-1.5 rounded-full bg-gray-400" />
              <span className="text-[9px] font-bold text-gray-400 uppercase tracking-wider">Tramos intermedios</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {intermedias.map(p => (
                <ParadaGridBtn key={p.parada} p={p} />
              ))}
            </div>
          </div>
        )}


        {/* ═══ TAB OFICINA (Efectivo entregado por secretaría en Vilcabamba / Malacatos) ═══ */}
        {tab === 'oficina' && (
          <div className="space-y-3 p-1">
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-xs text-emerald-950">
              <p className="font-black flex items-center gap-1.5">
                <Building2 className="w-4 h-4 text-emerald-700 flex-shrink-0" />
                Solo efectivo entregado en mano por secretaría
              </p>
              <p className="text-[11px] text-emerald-800 mt-1 leading-snug">
                No imprime papel ni participa en Viaje Gratis. Suma al Arqueo Ciego. Si hubo ventas por transferencia bancaria, regístralas en <strong>Caja Común</strong> al cerrar la frecuencia.
              </p>
            </div>

            {tiempoEstado.bloqueado && (
              <div className="space-y-2">
                <div className="bg-red-50 border border-red-300 rounded-xl p-3 text-xs text-red-900 font-bold flex items-center gap-2">
                  <Clock className="w-4 h-4 text-red-600 flex-shrink-0" />
                  <span>
                    {tiempoEstado.bloqueadoPorAnticipacion
                      ? `Salida programada ${estado.hora}. Ventana aún no habilitada.`
                      : `Límite de viaje alcanzado (${tiempoEstado.tiempoLimite} min). Ventana cerrada.`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full py-3 rounded-xl bg-[#912D26] text-white font-black text-xs flex items-center justify-center gap-2 active:scale-95"
                >
                  <span>Volver al Selector de Frecuencias</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}

            <div className="space-y-2.5">
              {oficinasRuta.map((oficina, idx) => {
                const regs = oficinaRegistros.filter(r => r.oficinaId === oficina.id);
                const yaRegistrada = regs.length > 0;
                const totalBoletosOficina = regs.reduce((s, r) => s + r.boletos, 0);
                const primeraHora = regs[0]?.hora || '';
                return (
                  <div
                    key={oficina.id}
                    className={`rounded-2xl border-2 p-3.5 transition-all ${
                      yaRegistrada
                        ? 'bg-emerald-50/70 border-emerald-300'
                        : 'bg-white border-gray-200 shadow-sm'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                          Parada #{idx + 1} en ruta
                        </div>
                        <h3 className="text-base font-black text-[#3A3A3A]">{oficina.nombre}</h3>
                      </div>
                      {yaRegistrada ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-600 text-white text-[11px] font-bold">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Registrada
                        </span>
                      ) : (
                        <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 text-[11px] font-bold">
                          Pendiente
                        </span>
                      )}
                    </div>

                    {yaRegistrada ? (
                      <div className="mt-2.5 space-y-2">
                        <div className="text-xs font-bold text-emerald-900 bg-white/80 border border-emerald-200 rounded-xl px-3 py-2 flex items-center justify-between">
                          <span>
                            ✓ Registrada ({primeraHora} · {totalBoletosOficina} bol.{regs.length > 1 ? ` · ${regs.length} entregas` : ''})
                          </span>
                          <span className="text-[10px] text-emerald-700 font-semibold">Ciego ✓</span>
                        </div>
                        <button
                          type="button"
                          disabled={tiempoEstado.bloqueado}
                          onClick={() => handleTapOficinaCard(oficina)}
                          className="w-full py-2.5 rounded-xl border border-emerald-300 bg-white hover:bg-emerald-50 text-emerald-800 font-bold text-xs flex items-center justify-center gap-1.5 active:scale-95 disabled:opacity-50"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Agregar adicional
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={tiempoEstado.bloqueado}
                        onClick={() => handleTapOficinaCard(oficina)}
                        className="mt-3 w-full py-3.5 rounded-xl bg-[#912D26] hover:bg-[#7A2520] text-white font-black text-sm flex items-center justify-center gap-2 shadow-md active:scale-95 disabled:bg-gray-300 disabled:text-gray-500"
                      >
                        <Building2 className="w-4 h-4" />
                        Registrar Efectivo Recibido
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setTab('principal')}
              className="w-full py-3 rounded-xl border border-gray-200 bg-white text-gray-600 font-bold text-xs active:scale-95"
            >
              ← Volver a Paradas en Ruta
            </button>
          </div>
        )}

        {/* Advertencia tarifa (dentro del scroll para no ensuciar la barra fija) */}
        {tab !== 'oficina' && parada && allParadas.some(p => p.parada === parada) && tarifaAuto > 0 && cobrado && parseFloat(cobrado) !== tarifaAuto && (
          <div className="text-center text-[11px] text-amber-600 bg-amber-50 rounded-lg px-3 py-1.5 mt-1">
            Oficial: ${tarifaAuto.toFixed(2)} — Diff: ${Math.abs(parseFloat(cobrado || '0') - tarifaAuto).toFixed(2)}
          </div>
        )}
      </div>

      {/* ─── BARRA FIJA INFERIOR: Parada manual + Monto + REGISTRAR (oculta en tab Oficina) ─── */}
      {tab !== 'oficina' && (
      <div className="bg-white border-t-2 border-gray-100 px-3 py-2 shadow-[0_-4px_12px_rgba(0,0,0,0.08)]">
        {/* Parada manual — siempre accesible sin scroll */}
        <div className="mb-2 relative" ref={suggestionsRef}>
          <input
            type="text"
            placeholder="Parada o destino..."
            value={parada}
            onChange={handleParadaManualChange}
            autoComplete="off"
            className="w-full px-3 py-2 rounded-lg bg-gray-50 text-sm text-[#3A3A3A] placeholder-gray-400 border border-gray-200 focus:outline-none focus:ring-2 focus:ring-[#912D26]/30 focus:border-[#912D26]/40"
          />
          {/* Dropdown de sugerencias */}
          {showSuggestions && suggestions.length > 0 && (
            <div className="absolute bottom-full left-0 right-0 mb-1 bg-white rounded-lg border border-gray-200 shadow-lg z-50 max-h-40 overflow-y-auto">
              {suggestions.map(name => (
                <button
                  key={name}
                  type="button"
                  onClick={() => handleSuggestionSelect(name)}
                  className="w-full text-left px-3 py-2.5 text-sm text-[#3A3A3A] hover:bg-[#912D26]/10 active:bg-[#912D26]/20 transition-colors border-b border-gray-50 last:border-b-0"
                >
                  {name}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="relative mb-2">
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 font-bold text-lg">$</span>
          <input
            ref={montoInputRef}
            type="number"
            inputMode="decimal"
            step="0.05"
            min={TARIFA_MINIMA}
            placeholder="0.00"
            value={cobrado}
            onChange={e => setCobrado(e.target.value)}
            className="w-full pl-8 pr-3 py-3 rounded-xl border-2 border-gray-200 bg-gray-50 text-2xl font-black text-[#3A3A3A] text-center focus:outline-none focus:ring-2 focus:ring-[#912D26]/30 focus:border-[#912D26]"
          />
        </div>

        {/* Advertencia preventiva 5 minutos antes del límite */}
        {tiempoEstado.enAlerta && (
          <div className="mb-2 bg-amber-50 border border-amber-300 rounded-xl p-2.5 text-xs text-amber-900 font-bold flex items-center gap-2 animate-pulse shadow-sm">
            <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0" />
            <span>
              ⚠️ Advertencia: Quedan {tiempoEstado.tiempoRestante} min de venta para esta frecuencia (cierre automático a los {tiempoEstado.tiempoLimite} min).
            </span>
          </div>
        )}

        {/* Notificación de Compuerta de Anticipación (Venta anticipada / Pernocta) */}
        {tiempoEstado.bloqueadoPorAnticipacion && (
          <div className="mb-2 bg-amber-50 border border-amber-300 rounded-xl p-3 text-xs text-amber-950 font-bold flex items-center gap-2 shadow-sm">
            <Clock className="w-4 h-4 text-amber-700 flex-shrink-0" />
            <span>
              ⏳ Salida programada en rol a las {estado.hora}{tiempoEstado.esPernocta ? " (Día 2 · Pernocta)" : ""}. La emisión de boletos se habilitará {tiempoEstado.tiempoAnticipacionMinutos ?? 45} min antes del rol{(tiempoEstado.offsetCabeceraMinutos ?? 0) > 0 ? ` (${Math.max(0, (tiempoEstado.tiempoAnticipacionMinutos ?? 45) - (tiempoEstado.offsetCabeceraMinutos ?? 0))} min antes de salida en parroquia)` : ""}.
            </span>
          </div>
        )}

        {/* Notificación cuando se alcanza el límite de tiempo */}
        {!tiempoEstado.bloqueadoPorAnticipacion && tiempoEstado.bloqueado && (
          <div className="mb-2 bg-red-50 border border-red-300 rounded-xl p-2.5 text-xs text-red-900 font-bold flex items-center gap-2 shadow-sm">
            <Clock className="w-4 h-4 text-red-600 flex-shrink-0" />
            <span>
              Límite de viaje alcanzado ({tiempoEstado.tiempoLimite} min). Nuevas ventas desactivadas para esta frecuencia.
            </span>
          </div>
        )}

        {/* Botón de Venta o Botón de Transición Constructiva si expiró el tiempo o es muy temprano */}
        {tiempoEstado.bloqueadoPorAnticipacion ? (
          <button
            type="button"
            onClick={onClose}
            className="w-full py-4 rounded-xl font-black text-sm sm:text-base bg-amber-600 hover:bg-amber-700 text-white shadow-lg flex items-center justify-center gap-2 active:scale-95 transition-all"
          >
            <span>⏳ Salida Programada {estado.hora} • Volver al Selector</span>
            <ArrowRight className="w-5 h-5 flex-shrink-0" />
          </button>
        ) : tiempoEstado.bloqueado ? (
          <button
            type="button"
            onClick={onClose}
            className="w-full py-4 rounded-xl font-black text-sm sm:text-base bg-[#912D26] hover:bg-[#7A2520] text-white shadow-lg flex items-center justify-center gap-2 active:scale-95 transition-all"
          >
            <span>🏁 Frecuencia Concluida ({tiempoEstado.tiempoLimite}m) • Pasar a Siguiente Vuelta</span>
            <ArrowRight className="w-5 h-5 flex-shrink-0" />
          </button>
        ) : (
          <button
            onClick={handleVenta}
            disabled={!canRegister}
            className={`w-full py-4 rounded-xl font-black text-lg flex items-center justify-center gap-2 transition-all active:scale-95 ${
              canRegister
                ? billetePendiente && billetePendiente > totalCobrado
                  ? 'bg-amber-600 text-white shadow-lg shadow-amber-200'
                  : 'bg-green-600 text-white shadow-lg shadow-green-200'
                : 'bg-[#D6D6D6] text-gray-400 cursor-not-allowed'
            }`}
          >
            <Check className="w-5 h-5" />
            <span>
              REGISTRAR {cantidad > 1 ? `${cantidad}x ${cobrado ? parseFloat(cobrado).toFixed(2) : '0.00'} = ${totalCobrado.toFixed(2)}` : `${cobrado ? parseFloat(cobrado).toFixed(2) : '0.00'}`}
              {billetePendiente && billetePendiente > totalCobrado
                ? " • VUELTO PEND. $" + (billetePendiente - totalCobrado).toFixed(2)
                : ''}
            </span>
          </button>
        )}

        {/* ─── Botones de Vuelto / Vuelto Pendiente en Ticket (1 toque opcional) ─── */}
        {canRegister && totalCobrado > 0 && (() => {
          const total = totalCobrado;
          const redondeo = Math.ceil(total);
          const billetes = [5, 10, 20].filter(b => b > total);
          const opciones: { paga: number; vuelto: number }[] = [];

          // Redondeo al dólar superior (si tiene decimales)
          if (redondeo > total) {
            opciones.push({ paga: redondeo, vuelto: parseFloat((redondeo - total).toFixed(2)) });
          }
          // Billetes estándar
          for (const b of billetes) {
            opciones.push({ paga: b, vuelto: parseFloat((b - total).toFixed(2)) });
          }

          if (opciones.length === 0) return null;
          return (
            <div className="mt-2">
              <div className="flex gap-1.5 justify-center">
                {opciones.map(o => {
                  const isSelected = billetePendiente === o.paga;
                  return (
                    <button
                      key={o.paga}
                      type="button"
                      onClick={() => setBilletePendiente(prev => (prev === o.paga ? null : o.paga))}
                      className={`rounded-lg px-2.5 py-1 flex flex-col items-center min-w-[64px] transition-all active:scale-95 border ${
                        isSelected
                          ? 'bg-amber-500 text-white border-amber-600 ring-2 ring-amber-300 shadow-md'
                          : 'bg-[#912D26]/10 text-[#912D26] border-transparent hover:bg-[#912D26]/15'
                      }`}
                    >
                      <span className={`text-[10px] font-bold ${isSelected ? 'text-white' : 'text-[#912D26]'}`}>
                        ${o.paga} {isSelected ? '⏳' : ''}
                      </span>
                      <span className={`text-sm font-black ${isSelected ? 'text-white' : 'text-[#912D26]'}`}>
                        ${o.vuelto.toFixed(2)}
                      </span>
                    </button>
                  );
                })}
              </div>
              {billetePendiente && billetePendiente > total && (
                <div className="mt-1.5 text-center text-[11px] font-extrabold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg py-1 px-2">
                  ⏳ Se imprimirá en el recibo: PENDIENTE DEVOLUCIÓN VUELTO ${(billetePendiente - total).toFixed(2)} (Billete ${billetePendiente})
                </div>
              )}
            </div>
          );
        })()}
      </div>
      )}

      {/* ─── MODAL ANTI-OLVIDO: Confirmación explícita para Adicional en Oficina ─── */}
      {confirmAdicionalOficina && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-sm p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center flex-shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-black text-[#3A3A3A]">
                  {confirmAdicionalOficina.oficina.nombre} ya registrada
                </h3>
                <p className="text-xs text-gray-600 mt-1 leading-relaxed">
                  Ya registraste esta oficina en la vuelta actual (<strong>{confirmAdicionalOficina.registros[0]?.hora} · {confirmAdicionalOficina.registros.reduce((s, r) => s + r.boletos, 0)} bol.</strong>).
                </p>
                <p className="text-xs text-amber-800 font-bold mt-2">
                  ¿La secretaría te entregó un boleto adicional nuevo o ya estaba incluido?
                </p>
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => setConfirmAdicionalOficina(null)}
                className="w-full py-3 rounded-xl bg-[#912D26] text-white font-black text-sm active:scale-95"
              >
                No, ya estaba anotado (Cancelar)
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = confirmAdicionalOficina.oficina;
                  setConfirmAdicionalOficina(null);
                  openOficinaModal(target, true);
                }}
                className="w-full py-3 rounded-xl border-2 border-emerald-600 text-emerald-800 font-bold text-xs active:scale-95"
              >
                Sí, agregar entrega adicional
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ─── MODAL RÁPIDO: Registro de Efectivo Entregado por Oficina ─── */}
      {oficinaModal && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-end sm:items-center justify-center p-4">
          <div className="bg-white rounded-t-3xl sm:rounded-2xl w-full max-w-md p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
                  <Building2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-[#3A3A3A]">
                    {oficinaModal.oficina.nombre}{oficinaModal.esAdicional ? ' (Adicional)' : ''}
                  </h3>
                  <p className="text-[11px] text-emerald-700 font-semibold">
                    Solo efectivo recibido en mano · No imprime
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOficinaModal(null)}
                className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="text-xs font-bold text-gray-600 block mb-1">
                Monto total entregado por secretaría ($) *
              </label>
              <div className="relative">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 font-black text-2xl">$</span>
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.05"
                  min="0.05"
                  placeholder="0.00"
                  value={oficinaMonto}
                  onChange={e => setOficinaMonto(e.target.value)}
                  autoFocus
                  className="w-full pl-10 pr-4 py-3.5 rounded-xl border-2 border-gray-200 bg-gray-50 text-3xl font-black text-[#3A3A3A] text-center focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-gray-600 block mb-1.5">
                N° de boletos entregados (opcional)
              </label>
              <div className="flex gap-1.5 mb-2">
                {[1, 2, 3, 4, 5].map(n => {
                  const isSel = oficinaBoletos === String(n);
                  return (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setOficinaBoletos(prev => (prev === String(n) ? '' : String(n)))}
                      className={`flex-1 py-2 rounded-lg font-black text-sm transition-all active:scale-95 ${
                        isSel ? 'bg-emerald-700 text-white shadow-sm' : 'bg-gray-100 text-[#3A3A3A]'
                      }`}
                    >
                      {n}
                    </button>
                  );
                })}
                <input
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max="99"
                  placeholder="Más"
                  value={oficinaBoletos}
                  onChange={e => setOficinaBoletos(e.target.value)}
                  className="w-16 px-2 py-2 rounded-lg border border-gray-200 bg-gray-50 text-center text-sm font-black text-[#3A3A3A] focus:outline-none focus:border-emerald-600"
                />
              </div>
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setOficinaModal(null)}
                className="flex-1 py-3.5 rounded-xl border-2 border-gray-200 text-gray-600 font-bold text-sm active:scale-95"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleRegistrarOficina}
                disabled={!(parseFloat(oficinaMonto) > 0)}
                className={`flex-1 py-3.5 rounded-xl font-black text-sm flex items-center justify-center gap-1.5 active:scale-95 transition-all ${
                  parseFloat(oficinaMonto) > 0
                    ? 'bg-emerald-700 text-white shadow-lg shadow-emerald-200'
                    : 'bg-gray-200 text-gray-400 cursor-not-allowed'
                }`}
              >
                <Check className="w-4 h-4" />
                <span>CONFIRMAR ${(parseFloat(oficinaMonto) || 0).toFixed(2)}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
