'use client';

import { useState, useMemo, useEffect, useCallback } from 'react';
import {
  Wrench,
  AlertTriangle,
  CheckCircle2,
  Clock,
  RotateCcw,
  Gauge,
  UserCheck,
  Save,
  Check,
  ChevronRight,
  ShieldCheck,
  Zap,
  X,
  Wind,
  Receipt,
  History,
  Building2,
  Calendar,
  Wifi,
  RefreshCw,
  Search,
  Filter,
  Droplets,
  FileText,
  Plus,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import { getAllBuses, getActiveBusId, getLatestBusOdometer, saveBusOdometer, subscribeToActiveBus, subscribeToBusOdometer, syncBusOdometerWithServer, getBusOdometerForDate } from '@/lib/fleet-storage';
import { getCatalogoMaestroGlobal } from '@/lib/mantenimiento-catalogo';
import { saveOwnerExpense, saveOwnerExpenseToApi } from '@/lib/owner-expenses-storage';
import { type PaymentMethod, type PaymentAbono } from '@/types/expenses';
import {
  saveParadaPago,
  getParadasPagoByBus,
  calcularDesgasteRegularizacion,
  filtrarParadasPagoOffline,
  calcularDurabilidadRepuesto,
  type ParadaPagoRegistro,
  type ParadaPagador,
  type SocioModalidadPago,
  type PiezaRepuestoItem,
} from '@/lib/paradas-vt-storage';
import { type MantenimientoBusItem } from '@/lib/mantenimiento-catalogo';
import { 
  getBusModuloMantenimientoActivo, 
  type EstacionServicioId, 
  ESTACIONES_SERVICIO_CONFIG, 
  getComboUnidad, 
  resolverCascadaEstacion, 
  getCategoriaContablePorEstacion,
  syncMantenimientoConfigConServidor,
  esLaborPropiaChofer,
  getEstacionNaturalItem,
  resolveMantenimientoItemsParaBus,
  pushEstadoItemsAlServidor,
  type EstadoMantenimientoItem,
} from '@/lib/mantenimiento-estaciones';
import { syncMantenimientoBidireccional, flushMantenimientoOutbox, getMantenimientoOutbox } from '@/lib/mantenimiento-sync';
import { MantenimientoSyncChip } from './MantenimientoSyncDiagnostic';
import { ChoferTurnoVentanasCard } from './ChoferTurnoVentanasCard';
import { ChoferJornadaCard } from './ChoferJornadaCard';
import { ChoferDisponibilidadCard } from './ChoferDisponibilidadCard';
import { getConfiguracionFlotaLocal } from '@/lib/vt-ventanas-storage';
import { sincronizarArqueosYCalibracion } from '@/lib/turno-secuencia-tracker';

function determinarTipoMantenimientoExperto(p: ParadaPagoRegistro): {
  tipo: string;
  badgeClass: string;
  icono: string;
} {
  const est = (p.estacionId || '').toUpperCase();
  const desc = ((p.detalleTrabajo || '') + ' ' + (p.notas || '') + ' ' + (p.taller || '')).toLowerCase();

  if (
    est.includes('ARREGLO') ||
    desc.includes('novedad / arreglo') ||
    desc.includes('revisión / garantía') ||
    desc.includes('revision / garantia') ||
    desc.includes('arreglo') ||
    desc.includes('enlainar') ||
    desc.includes('soldadura') ||
    desc.includes('cruceta') ||
    desc.includes('fusible') ||
    desc.includes('foco') ||
    desc.includes('terminales') ||
    desc.includes('parchada')
  ) {
    return {
      tipo: 'Arreglo Rápido / Novedad en Ruta',
      badgeClass: 'bg-orange-100 text-orange-900 border-orange-300 font-extrabold',
      icono: '🔧',
    };
  }
  if (est === 'LUBRICADORA' || desc.includes('aceite') || desc.includes('lubric') || desc.includes('filtro')) {
    return {
      tipo: 'Preventivo Mayor de Fosa (Fluidos y Filtración)',
      badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300 font-extrabold',
      icono: '🛢️',
    };
  }
  if (est === 'FRENOS_RUEDAS' || desc.includes('freno') || desc.includes('zapata') || desc.includes('pulm') || desc.includes('aire')) {
    return {
      tipo: 'Seguridad Activa Crítica (Frenos y Neumática)',
      badgeClass: 'bg-rose-100 text-rose-800 border-rose-300 font-extrabold',
      icono: '🛑',
    };
  }
  if (est === 'LLANTAS' || desc.includes('llanta') || desc.includes('reencauche') || desc.includes('neumatic')) {
    return {
      tipo: 'Tren Rodante (Neumáticos y Reencauche)',
      badgeClass: 'bg-amber-100 text-amber-900 border-amber-300 font-extrabold',
      icono: '🛞',
    };
  }
  if (est === 'ELECTROAUTO' || desc.includes('alternador') || desc.includes('bater') || desc.includes('carbon') || desc.includes('electr')) {
    return {
      tipo: 'Sistema Eléctrico y Carga (24V)',
      badgeClass: 'bg-blue-100 text-blue-800 border-blue-300 font-extrabold',
      icono: '⚡',
    };
  }
  if (est === 'ALINEACION' || desc.includes('alinea') || desc.includes('balanceo') || desc.includes('direccion')) {
    return {
      tipo: 'Geometría y Dirección (Alineación / Balanceo)',
      badgeClass: 'bg-cyan-100 text-cyan-800 border-cyan-300 font-extrabold',
      icono: '🧭',
    };
  }
  if (est === 'MNT_MAYOR' || est === 'MOTOR_MECANICO' || desc.includes('caja') || desc.includes('corona') || desc.includes('embrague') || desc.includes('muelle')) {
    return {
      tipo: 'Mantenimiento Mayor / Tren Motriz y Suspensión',
      badgeClass: 'bg-purple-100 text-purple-800 border-purple-300 font-extrabold',
      icono: '🛠️',
    };
  }
  if (p.detalleTrabajo || p.esRetroactivo) {
    return {
      tipo: 'Mantenimiento Correctivo / Novedad en Ruta',
      badgeClass: 'bg-orange-100 text-orange-900 border-orange-300 font-extrabold',
      icono: '🔧',
    };
  }
  return {
    tipo: 'Mantenimiento General de Flota',
    badgeClass: 'bg-slate-100 text-slate-800 border-slate-300 font-bold',
    icono: '⚙️',
  };
}

function getKmPromedioDiarioFlota(): number {
  try {
    const cfg = getConfiguracionFlotaLocal();
    if (cfg && cfg.vts && cfg.vts.length > 0) {
      const totalKm = cfg.vts.reduce((sum, v) => sum + (v.kmTeoricoTotal || 250), 0);
      const divisor = cfg.modoRetenActivo ? 16 : 15;
      return Math.round(totalKm / divisor) || 280;
    }
  } catch {
    // fallback
  }
  return 280;
}

function calcularProyeccionTiempo(kmRestantes: number, kmDia: number = getKmPromedioDiarioFlota()): { texto: string; badgeClass: string } {
  if (kmRestantes <= 0) {
    return {
      texto: '¡Fosa hoy!',
      badgeClass: 'bg-rose-100 text-rose-800 border-rose-300 font-black',
    };
  }
  const dias = Math.max(1, Math.round(kmRestantes / kmDia));
  if (dias === 1) {
    return {
      texto: '~1 día de ruta (hoy o mañana)',
      badgeClass: 'bg-amber-100 text-amber-900 border-amber-300 font-extrabold',
    };
  }
  if (dias <= 3) {
    return {
      texto: `~${dias} días (esta semana)`,
      badgeClass: 'bg-amber-50 text-amber-900 border-amber-200 font-bold',
    };
  }
  if (dias <= 7) {
    return {
      texto: `~${dias} días (~1 sem)`,
      badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200 font-bold',
    };
  }
  if (dias <= 15) {
    return {
      texto: `~${dias} días (quincena)`,
      badgeClass: 'bg-slate-100 text-slate-700 border-slate-200 font-medium',
    };
  }
  if (dias <= 30) {
    return {
      texto: `~${dias} días (~1 mes)`,
      badgeClass: 'bg-slate-50 text-slate-600 border-slate-200 font-medium',
    };
  }
  const meses = (dias / 30).toFixed(1);
  return {
    texto: `~${meses} meses`,
    badgeClass: 'bg-slate-50 text-slate-500 border-slate-200 font-medium',
  };
}

export function ChoferMantenimientoWidget({
  user,
  onVerMas,
  onGoToHistory,
  recordCount,
}: {
  user?: any;
  onVerMas?: () => void;
  onGoToHistory?: () => void;
  recordCount?: number;
}) {
  const { toast } = useToast();

  const [activeBusId, setActiveBusId] = useState<string>(() => {
    if (typeof window === 'undefined') return 'BUS-01';
    return getActiveBusId();
  });

  const buses = getAllBuses();
  const currentBus = buses.find(b => b.id === activeBusId);
  const disco = currentBus?.numeroDisco || '01';

  const resolverKmActual = useCallback((busId: string): number => {
    if (typeof window === 'undefined') return 187420;
    const busesList = getAllBuses();
    const current = busesList.find(b => b.id === busId);
    const disco = current?.numeroDisco || '01';

    const audited = getLatestBusOdometer(disco);
    if (audited && audited.kmFinal) {
      const num = parseInt(audited.kmFinal, 10);
      if (!isNaN(num) && num > 0) return num;
    }
    const savedKm = localStorage.getItem(`rg_last_km_${busId}`);
    if (savedKm) {
      const num = parseInt(savedKm, 10);
      if (!isNaN(num) && num > 0) return num;
    }
    const savedKmDisco = localStorage.getItem(`rg_last_km_${disco}`);
    if (savedKmDisco) {
      const num = parseInt(savedKmDisco, 10);
      if (!isNaN(num) && num > 0) return num;
    }
    if (current && (current as any).odometroInicial) {
      const num = parseInt((current as any).odometroInicial, 10);
      if (!isNaN(num) && num > 0) return num;
    }
    if (disco === '01' || busId === 'BUS-01') return 893485;
    return 187420;
  }, []);

  const [kmActual, setKmActual] = useState<number>(() => resolverKmActual(getActiveBusId()));

  const cargarItems = useCallback((busId: string): MantenimientoBusItem[] => {
    if (typeof window === "undefined") return [];
    const currentKm = resolverKmActual(busId) || 893485;
    // FASE 2 y 3: Motor unificado que aplica jerarquía SuperAdmin + Overrides del Socio + Odómetro
    return resolveMantenimientoItemsParaBus(busId, currentKm);
  }, [resolverKmActual]);

  // Tareas asignadas al Chofer y Catálogo Completo del Bus
  const [items, setItems] = useState<MantenimientoBusItem[]>(() => cargarItems(getActiveBusId()));
  // FASE 1: Selector de Alcance en 1 Toque (Mis Tareas vs Todo el Bus)
  const [filtroAlcance, setFiltroAlcance] = useState<'CHOFER' | 'TODOS'>('CHOFER');
  // FASE 3: Semáforo Táctil Reactivo (3 Chips) y Acordeón de Talleres
  const [filtroSemaforo, setFiltroSemaforo] = useState<'TODOS' | 'VENCIDOS' | 'POR_VENCER' | 'AL_DIA'>('TODOS');
  const [mostrarTalleresEspecializados, setMostrarTalleresEspecializados] = useState<boolean>(false);
  const [mostrarDetalleRadar, setMostrarDetalleRadar] = useState<boolean>(false);
  // FASE 2 y 3: Búsqueda, Filtros de Estación y Pagador Offline para el Historial
  const [busquedaHistorial, setBusquedaHistorial] = useState<string>('');
  const [filtroEstacionHistorial, setFiltroEstacionHistorial] = useState<string>('TODAS');
  const [filtroPagadorHistorial, setFiltroPagadorHistorial] = useState<'TODOS' | 'CHOFER' | 'AYUDANTE' | 'SOCIO'>('TODOS');
  const [, setComboSyncCounter] = useState<number>(0);
  const [outboxCount, setOutboxCount] = useState<number>(() => {
    if (typeof window === 'undefined') return 0;
    return getMantenimientoOutbox().length;
  });

  // Modal para Novedad / Arreglo Rápido Fuera de Catálogo (v3.60.12 / v3.61.79)
  const [isArregloModalOpen, setIsArregloModalOpen] = useState<boolean>(false);
  const [arregloDescripcion, setArregloDescripcion] = useState<string>('');
  const [arregloKm, setArregloKm] = useState<string>('');
  const [arregloFecha, setArregloFecha] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [arregloTaller, setArregloTaller] = useState<string>('');
  const [arregloFactura, setArregloFactura] = useState<string>('');
  const [arregloCosto, setArregloCosto] = useState<string>('');
  const [arregloPagador, setArregloPagador] = useState<ParadaPagador>('AYUDANTE');
  const [arregloSocioModalidad, setArregloSocioModalidad] = useState<SocioModalidadPago>('TRANSFERENCIA_TOTAL');
  const [arregloSocioAbono, setArregloSocioAbono] = useState<string>('');
  const [arregloIsSaving, setArregloIsSaving] = useState<boolean>(false);
  // Campos Técnicos de Mantenimiento y Repuestos (v3.61.79)
  const [arregloImpresiones, setArregloImpresiones] = useState<string>('');
  const [arregloPiezas, setArregloPiezas] = useState<PiezaRepuestoItem[]>([]);
  const [arregloManoObra, setArregloManoObra] = useState<string>('');
  const [arregloAyudanteKmRef, setArregloAyudanteKmRef] = useState<{ date: string; kmFinal: string; esExacto?: boolean } | null>(null);

  // Sincronización oficial del odómetro del ayudante para Arreglo en Ruta (v3.61.79)
  useEffect(() => {
    if (!isArregloModalOpen || !arregloFecha) {
      setArregloAyudanteKmRef(null);
      return;
    }
    let cancelled = false;
    getBusOdometerForDate(disco, arregloFecha).then((res) => {
      if (!cancelled && res && res.kmFinal) {
        setArregloAyudanteKmRef({ date: res.date, kmFinal: String(res.kmFinal), esExacto: res.esExacto });
        const parsed = parseInt(String(res.kmFinal), 10);
        if (!isNaN(parsed) && parsed > 0) {
          setArregloKm((prev) => (!prev || prev === '0' || prev === kmActual.toString() ? parsed.toString() : prev));
        }
      } else if (!cancelled) {
        setArregloAyudanteKmRef(null);
      }
    });
    return () => { cancelled = true; };
  }, [isArregloModalOpen, arregloFecha, disco, kmActual]);

  // Cálculo automático de durabilidad del repuesto/trabajo (v3.61.79)
  const arregloDurabilidadInfo = useMemo(() => {
    const kmNum = parseInt(arregloKm || '', 10) || kmActual;
    if (!kmNum || kmNum <= 0) return null;
    const textoEval = (
      (arregloDescripcion || '') + ' ' +
      arregloPiezas.map((p) => p.descripcion + ' ' + (p.marca || '')).join(' ')
    ).trim();
    if (!textoEval) return null;
    return calcularDurabilidadRepuesto(activeBusId, textoEval, kmNum, arregloFecha);
  }, [activeBusId, arregloDescripcion, arregloPiezas, arregloKm, kmActual, arregloFecha]);

  const handleAddPiezaArreglo = () => {
    const nueva: PiezaRepuestoItem = {
      id: `pz-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      descripcion: '',
      esOriginal: true,
      marca: '',
    };
    setArregloPiezas((prev) => [...prev, nueva]);
  };

  const handleUpdatePiezaArreglo = (id: string, updates: Partial<PiezaRepuestoItem>) => {
    setArregloPiezas((prev) =>
      prev.map((pz) => (pz.id === id ? { ...pz, ...updates } : pz))
    );
  };

  const handleRemovePiezaArreglo = (id: string) => {
    setArregloPiezas((prev) => prev.filter((pz) => pz.id !== id));
  };

  // Suscripción reactiva al cambio de unidad física y al odómetro auditado (Arqueo de Llegada)
  useEffect(() => {
    const unsubBus = subscribeToActiveBus((bus) => {
      setActiveBusId(bus.id);
      setKmActual(resolverKmActual(bus.id));
      setItems(cargarItems(bus.id));
      setHistorialParadas(getParadasPagoByBus(bus.id));
    });

    const unsubOdo = subscribeToBusOdometer((data) => {
      const busesList = getAllBuses();
      const current = busesList.find(b => b.id === activeBusId);
      const disco = current?.numeroDisco || '01';
      if (data.numeroDisco === disco || data.busId === activeBusId) {
        const num = parseInt(data.kmFinal, 10);
        if (!isNaN(num) && num > 0) {
          setKmActual(num);
        }
      }
    });

    const handleConfigSync = () => {
      setItems(cargarItems(activeBusId));
    };
    window.addEventListener('rg_mantenimiento_config_sync', handleConfigSync);

    // FASE 3: Suscripción reactiva en vivo a cambios de intervalos auditados en BD y catálogo
    const handleIntervaloUpdated = (e: any) => {
      if (!e.detail || e.detail.busId === activeBusId) {
        setItems(cargarItems(activeBusId));
      }
    };
    window.addEventListener('rg_mantenimiento_intervalo_updated', handleIntervaloUpdated);
    window.addEventListener('rg_catalogo_maestro_updated', handleConfigSync);
    window.addEventListener('rg_mantenimientos_auto_reconciliados', handleConfigSync);

    const handleParadasSync = () => {
      setHistorialParadas(getParadasPagoByBus(activeBusId));
    };
    const handleCombosSync = () => {
      setComboSyncCounter(c => c + 1);
      // Si el chofer tiene el modal de una estación abierto, actualizar la receta en vivo
      setEstacionSeleccionadaChofer(currEst => {
        if (currEst) {
          const comboData = getComboUnidad(activeBusId, currEst);
          setEstacionItemsChofer(comboData.items);
          const checksMap: Record<string, boolean> = {};
          comboData.items.forEach(it => {
            checksMap[it.codigo] = it.preMarcado;
          });
          setEstacionChecksChofer(checksMap);
        }
        return currEst;
      });
    };
    window.addEventListener('rg_paradas_pago_updated', handleParadasSync);
    window.addEventListener('rg_combo_unidad_actualizado', handleCombosSync);

    const handleOutboxUpdate = () => {
      setOutboxCount(getMantenimientoOutbox().length);
    };
    const handleSyncExito = (e: any) => {
      const count = e?.detail?.count || 1;
      setOutboxCount(getMantenimientoOutbox().length);
      toast({
        title: '✅ Mantenimientos Sincronizados',
        description: `${count} servicio(s) pendiente(s) subidos a la nube con éxito.`,
      });
    };
    window.addEventListener('rg_mantenimiento_outbox_updated', handleOutboxUpdate);
    window.addEventListener('rg_mantenimiento_sincronizado_exito', handleSyncExito);

    // Sincronización bidireccional automática al detectar conexión a internet (Frecuencia en Ruta)
    const handleOnline = () => {
      syncMantenimientoBidireccional(activeBusId).then(() => {
        setItems(cargarItems(activeBusId));
        setHistorialParadas(getParadasPagoByBus(activeBusId));
        setOutboxCount(getMantenimientoOutbox().length);
      }).catch(() => {});
      const busesList = getAllBuses();
      const current = busesList.find(b => b.id === activeBusId);
      const curDisco = current?.numeroDisco || '01';
      syncBusOdometerWithServer(curDisco).then((serverKm) => {
        if (serverKm && serverKm > 0) {
          setKmActual(serverKm);
          setItems(cargarItems(activeBusId));
        }
      }).catch(() => {});
      sincronizarArqueosYCalibracion(curDisco, activeBusId).catch(() => {});
    };
    window.addEventListener('online', handleOnline);

    // Disparar sincronización silenciosa de entrada diferida (2 segundos) para no competir con el render inicial del Chofer
    let initTimer: any = null;
    if (typeof navigator !== 'undefined' && navigator.onLine) {
      initTimer = setTimeout(() => {
        syncMantenimientoBidireccional(activeBusId).then(() => {
          setItems(cargarItems(activeBusId));
          setHistorialParadas(getParadasPagoByBus(activeBusId));
          setOutboxCount(getMantenimientoOutbox().length);
        }).catch(() => {});
        const busesList = getAllBuses();
        const current = busesList.find(b => b.id === activeBusId);
        const curDisco = current?.numeroDisco || '01';
        syncBusOdometerWithServer(curDisco).then((serverKm) => {
          if (serverKm && serverKm > 0) {
            setKmActual(serverKm);
            setItems(cargarItems(activeBusId));
          }
        }).catch(() => {});
        sincronizarArqueosYCalibracion(curDisco, activeBusId).catch(() => {});
      }, 2000);
    }

    return () => {
      if (initTimer) clearTimeout(initTimer);
      unsubBus();
      unsubOdo();
      window.removeEventListener('rg_mantenimiento_config_sync', handleConfigSync);
      window.removeEventListener('rg_mantenimiento_intervalo_updated', handleIntervaloUpdated);
      window.removeEventListener('rg_catalogo_maestro_updated', handleConfigSync);
      window.removeEventListener('rg_mantenimientos_auto_reconciliados', handleConfigSync);
      window.removeEventListener('rg_paradas_pago_updated', handleParadasSync);
      window.removeEventListener('rg_combo_unidad_actualizado', handleCombosSync);
      window.removeEventListener('rg_mantenimiento_outbox_updated', handleOutboxUpdate);
      window.removeEventListener('rg_mantenimiento_sincronizado_exito', handleSyncExito);
      window.removeEventListener('online', handleOnline);
    };
  }, [activeBusId, resolverKmActual, cargarItems]);

  // Historial de Mantenimientos y Paradas de Taller del Autobús (Fase A)
  const [isHistorialModalOpen, setIsHistorialModalOpen] = useState(false);
  const [isSyncingManual, setIsSyncingManual] = useState(false);

  const ejecutarSincronizacionManual = async () => {
    if (isSyncingManual) return;
    setIsSyncingManual(true);
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        toast({
          title: '📶 Modo Fuera de Línea',
          description: 'No hay conexión a internet actualmente. Los datos se mantienen protegidos localmente.',
          variant: 'destructive',
        });
        setIsSyncingManual(false);
        return;
      }
      const res = await syncMantenimientoBidireccional(activeBusId);
      setItems(cargarItems(activeBusId));
      setHistorialParadas(getParadasPagoByBus(activeBusId));
      setOutboxCount(getMantenimientoOutbox().length);
      toast({
        title: '☁️ Nube y Base de Datos Al Día',
        description: `Sincronización completa. ${res.downloaded} registros consultados y respaldados en PostgreSQL.`,
      });
    } catch (err) {
      toast({
        title: 'Aviso de Red',
        description: 'La sincronización se completará automáticamente en segundo plano.',
      });
    } finally {
      setIsSyncingManual(false);
    }
  };
  const [historialParadas, setHistorialParadas] = useState<ParadaPagoRegistro[]>(() => {
    if (typeof window === 'undefined') return [];
    return getParadasPagoByBus(getActiveBusId());
  });

  // Modal rápido de registro para el chofer
  const [modalItem, setModalItem] = useState<MantenimientoBusItem | null>(null);
  const [registroKm, setRegistroKm] = useState<string>('');
  const [registroFecha, setRegistroFecha] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [registroCosto, setRegistroCosto] = useState<string>('');
  const [registroTaller, setRegistroTaller] = useState<string>('');
  const [pagadorRegistroRapido, setPagadorRegistroRapido] = useState<'AYUDANTE' | 'SOCIO'>('AYUDANTE');
  const [ayudanteKmRefModal, setAyudanteKmRefModal] = useState<{ date: string; kmFinal: number | null; esExacto: boolean } | null>(null);
  const [ayudanteKmRefEstacion, setAyudanteKmRefEstacion] = useState<{ date: string; kmFinal: number | null; esExacto: boolean } | null>(null);
  const [ayudanteKmRefCombo, setAyudanteKmRefCombo] = useState<{ date: string; kmFinal: number | null; esExacto: boolean } | null>(null);

  useEffect(() => {
    if (!modalItem || !registroFecha) {
      setAyudanteKmRefModal(null);
      return;
    }
    let cancelled = false;
    getBusOdometerForDate(disco, registroFecha).then((res) => {
      if (!cancelled && res && res.kmFinal) {
        setAyudanteKmRefModal({ date: res.date, kmFinal: res.kmFinal, esExacto: res.esExacto });
      } else if (!cancelled) {
        setAyudanteKmRefModal(null);
      }
    });
    return () => { cancelled = true; };
  }, [modalItem, registroFecha, disco]);

  const handleGuardarRegistroChofer = () => {
    if (!modalItem) return;
    const km = parseInt(registroKm, 10);
    if (isNaN(km) || km <= 0) {
      toast({
        title: 'Kilometraje inválido',
        description: 'Ingresa la lectura que marca el velocímetro/tacómetro.',
        variant: 'destructive',
      });
      return;
    }

    const today = new Date().toISOString().split('T')[0];
    const fechaFinal = registroFecha || today;
    const costoNum = parseFloat(registroCosto) || 0;
    const tallerFinal = registroTaller.trim() || 'Servicio en Ruta (Chofer)';
    const storageKey = `rg_mantenimientos_v2_${activeBusId}`;

    // Actualizar en el storage completo del bus
    let fullList: MantenimientoBusItem[] = [];
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) fullList = JSON.parse(saved);
    } catch {}

    const updatedFull = fullList.map(it =>
      it.id === modalItem.id
        ? {
            ...it,
            ultimoKm: km,
            fechaUltimo: fechaFinal,
            costoEstimado: costoNum > 0 ? costoNum : it.costoEstimado,
            tallerMecanico: tallerFinal,
          }
        : it
    );

    localStorage.setItem(storageKey, JSON.stringify(updatedFull));

    // Actualizar lista local de widget
    setItems(prev =>
      prev.map(it =>
        it.id === modalItem.id
          ? {
              ...it,
              ultimoKm: km,
              fechaUltimo: fechaFinal,
              costoEstimado: costoNum > 0 ? costoNum : it.costoEstimado,
              tallerMecanico: tallerFinal,
            }
          : it
      )
    );

    // BLINDAJE DE AUTORIDAD: El chofer registra el kilometraje de la pieza para calcular el próximo
    // cambio (odometroServicio), pero NUNCA muta el odómetro general del autobús.
    // El odómetro oficial del bus solo avanza con el cierre del ayudante o calibración del socio.

    // Persistir parada técnica en historial y sincronizar a BD central
    const paradaId = `parada-chofer-${Date.now()}`;
    const expenseId = `gasto-mnt-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`;

    saveParadaPago({
      id: paradaId,
      busId: activeBusId,
      disco,
      fecha: fechaFinal,
      estacionId: 'SERVICIO_INDIVIDUAL',
      estacionNombre: modalItem.nombre,
      taller: tallerFinal,
      odometroKm: km,
      odometroServicio: km,
      odometroActualBus: kmActual,
      esRetroactivo: km < kmActual || fechaFinal < today,
      kmRodadosDesdeServicio: Math.max(0, kmActual - km),
      costoTotal: costoNum,
      pagador: pagadorRegistroRapido,
      montoCubiertoAyudante: pagadorRegistroRapido === 'AYUDANTE' ? costoNum : 0,
      descontadoEnVT: pagadorRegistroRapido === 'AYUDANTE',
      detalleTrabajo: `${modalItem.nombre} - Cambio / Servicio realizado`,
      itemsRealizados: [modalItem.nombre],
      codigosMantenimiento: modalItem.codigo ? [modalItem.codigo] : [],
      ownerExpenseId: expenseId,
      createdAt: new Date().toISOString(),
    });

    if (modalItem.codigo) {
      pushEstadoItemsAlServidor(activeBusId, {
        [modalItem.codigo]: {
          ultimoKm: km,
          fechaUltimo: fechaFinal,
          tallerMecanico: tallerFinal,
          costoEstimado: costoNum > 0 ? costoNum : modalItem.costoEstimado,
        },
      });
    }

    const descGasto = costoNum > 0
      ? `[${modalItem.codigo || 'MNT-ITEM'}] ${modalItem.nombre} (Km ${km.toLocaleString()}) - ${tallerFinal}`
      : `[${modalItem.codigo || 'MNT-ITEM'}] ${modalItem.nombre} (Km ${km.toLocaleString()}) - ${tallerFinal} [Sin costo / Garantía]`;

    saveOwnerExpenseToApi({
      id: expenseId,
      busId: activeBusId,
      category: 'OTROS',
      description: descGasto,
      provider: tallerFinal,
      totalAmount: costoNum,
      paidAmount: costoNum,
      pendingBalance: 0,
      paymentMethod: 'EFECTIVO',
      status: 'PAGADO',
      expenseDate: fechaFinal,
      createdAt: new Date().toISOString(),
    }).then(res => {
      if (res.syncedToCloud) {
        toast({
          title: '☁️ Sincronizado en Base de Datos Central',
          description: `${modalItem.nombre} asentado y guardado en la base de datos central exitosamente.`,
        });
      } else {
        toast({
          title: '📡 Guardado Local (Sin Conexión)',
          description: 'Sin internet al asentar. La información está segura en el teléfono y se sincronizará a la base de datos automáticamente al recuperar la señal.',
        });
      }
    }).catch(() => {
      toast({
        title: '📡 Guardado Local (Sin Conexión)',
        description: 'Guardado localmente. Se sincronizará a la base de datos central al restablecer la conexión.',
      });
    });

    toast({
      title: 'Mantenimiento Asentado',
      description: `${modalItem.nombre} registrado con éxito en ${km.toLocaleString()} km.`,
    });

    setModalItem(null);
  };

  // FASE 2: Modal Oficial de Estaciones de Taller / Combos de Parada del Chofer
  const [estacionSeleccionadaChofer, setEstacionSeleccionadaChofer] = useState<EstacionServicioId | null>(null);
  const [estacionItemsChofer, setEstacionItemsChofer] = useState<{ codigo: string; nombre: string; intervaloKm: number; preMarcado: boolean; opcionalTexto?: string }[]>([]);
  const [estacionChecksChofer, setEstacionChecksChofer] = useState<Record<string, boolean>>({});
  const [estacionKmChofer, setEstacionKmChofer] = useState<string>('');
  const [estacionModoRetroactivoChofer, setEstacionModoRetroactivoChofer] = useState<boolean>(false);
  const [estacionKmServicioChofer, setEstacionKmServicioChofer] = useState<string>('');
  const [estacionFechaServicioChofer, setEstacionFechaServicioChofer] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [estacionCostoChofer, setEstacionCostoChofer] = useState<string>('');
  const [estacionFacturaChofer, setEstacionFacturaChofer] = useState<string>('');
  const [estacionTallerChofer, setEstacionTallerChofer] = useState<string>('');
  // Sub-fase 3.1: Bifurcación de Pagador de Parada y Modalidad del Socio
  const [pagadorChofer, setPagadorChofer] = useState<ParadaPagador>('AYUDANTE');
  const [socioModalidadChofer, setSocioModalidadChofer] = useState<SocioModalidadPago>('TRANSFERENCIA_TOTAL');
  const [socioAbonoChofer, setSocioAbonoChofer] = useState<string>('');

  useEffect(() => {
    if (!estacionSeleccionadaChofer || !estacionFechaServicioChofer) {
      setAyudanteKmRefEstacion(null);
      return;
    }
    let cancelled = false;
    getBusOdometerForDate(disco, estacionFechaServicioChofer).then((res) => {
      if (!cancelled && res && res.kmFinal) {
        setAyudanteKmRefEstacion({ date: res.date, kmFinal: res.kmFinal, esExacto: res.esExacto });
      } else if (!cancelled) {
        setAyudanteKmRefEstacion(null);
      }
    });
    return () => { cancelled = true; };
  }, [estacionSeleccionadaChofer, estacionFechaServicioChofer, disco]);

  // FASE 2: Micro-Modal de Rutina Propia $0 del Chofer
  const [itemRutinaModal, setItemRutinaModal] = useState<MantenimientoBusItem | null>(null);

  // Abrir Modal de Parada de Taller cargando la receta oficial del socio (con soporte para ítem pre-marcado)
  const handleAbrirEstacionChofer = (estacionId: EstacionServicioId, itemCodigoInicial?: string) => {
    const config = ESTACIONES_SERVICIO_CONFIG[estacionId];
    if (!config) return;

    // Cargar combo de la unidad afinado por el socio en Fase 1
    const comboData = getComboUnidad(activeBusId, estacionId);
    
    // Checks basados en la receta del socio
    const checksMap: Record<string, boolean> = {};
    comboData.items.forEach(it => {
      checksMap[it.codigo] = it.preMarcado;
    });

    // Si se abrió desde una tarjeta específica, pre-marcar el ítem y asegurar que esté en la lista
    if (itemCodigoInicial) {
      checksMap[itemCodigoInicial] = true;
      const existeEnCombo = comboData.items.some(it => it.codigo === itemCodigoInicial);
      if (!existeEnCombo) {
        const catItem = getCatalogoMaestroGlobal().find(c => c.codigo === itemCodigoInicial);
        if (catItem) {
          comboData.items.push({
            codigo: catItem.codigo,
            nombre: catItem.nombre,
            intervaloKm: catItem.intervaloKmOficial,
            preMarcado: true,
            opcionalTexto: 'Seleccionado desde lista',
          });
        }
      }
    }

    setEstacionSeleccionadaChofer(estacionId);
    setEstacionItemsChofer(comboData.items);
    setEstacionChecksChofer(checksMap);
    setEstacionKmChofer(kmActual.toString());
    setEstacionModoRetroactivoChofer(false);
    setEstacionKmServicioChofer(kmActual.toString());
    setEstacionFechaServicioChofer(new Date().toISOString().split('T')[0]);
    setEstacionCostoChofer('');
    setEstacionFacturaChofer('');
    setPagadorChofer('AYUDANTE');
    setSocioModalidadChofer('TRANSFERENCIA_TOTAL');
    setSocioAbonoChofer('');
    setEstacionTallerChofer(
      estacionId === 'LUBRICADORA' ? 'Lubricadora Vilcabamba' :
      estacionId === 'FRENOS_RUEDAS' ? 'Taller de Frenos Don Fausto' :
      estacionId === 'MNT_MAYOR' ? 'Taller Mecánico Especializado Hino' :
      estacionId === 'ADMISION_AIRE' ? 'Taller de Filtros y Neumática' :
      estacionId === 'ALINEACION' ? 'Serviteca y Alineación Continental' :
      estacionId === 'RADIADOR' ? 'Taller Radiadores Loja' : 'Terminal / Taller Parada'
    );
  };

  // Asentar labor directa de chofer a costo $0 con soporte para Deshacer
  const handleAsentarLaborPropiaChofer = (item: MantenimientoBusItem) => {
    const today = new Date().toISOString().split('T')[0];
    const prevUltimoKm = item.ultimoKm;
    const prevFechaUltimo = item.fechaUltimo;
    const prevTaller = item.tallerMecanico;
    const storageKey = `rg_mantenimientos_v2_${activeBusId}`;

    let fullList: MantenimientoBusItem[] = [];
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) fullList = JSON.parse(saved);
    } catch {}

    const updatedFull = fullList.map(it =>
      it.id === item.id
        ? {
            ...it,
            ultimoKm: kmActual,
            fechaUltimo: today,
            costoEstimado: 0,
            tallerMecanico: 'Chofer (Mano de obra propia)',
          }
        : it
    );
    localStorage.setItem(storageKey, JSON.stringify(updatedFull));

    setItems(prev =>
      prev.map(it =>
        it.id === item.id
          ? {
              ...it,
              ultimoKm: kmActual,
              fechaUltimo: today,
              costoEstimado: 0,
              tallerMecanico: 'Chofer (Mano de obra propia)',
            }
          : it
      )
    );

    const paradaId = `parada-chofer-rutina-${Date.now()}`;
    const expenseId = `gasto-rutina-${Date.now()}`;

    saveParadaPago({
      id: paradaId,
      busId: activeBusId,
      disco,
      fecha: today,
      estacionId: 'CHOFER_RUTINA',
      estacionNombre: 'Rutina Directa de Chofer',
      taller: 'Chofer (Mano de obra propia)',
      odometroKm: kmActual,
      odometroServicio: kmActual,
      odometroActualBus: kmActual,
      esRetroactivo: false,
      kmRodadosDesdeServicio: 0,
      costoTotal: 0,
      pagador: 'AYUDANTE',
      montoCubiertoAyudante: 0,
      descontadoEnVT: true,
      detalleTrabajo: `${item.nombre} - Mano de obra propia ($0)`,
      itemsRealizados: [item.nombre],
      codigosMantenimiento: item.codigo ? [item.codigo] : [],
      ownerExpenseId: expenseId,
      createdAt: new Date().toISOString(),
    });

    if (item.codigo) {
      pushEstadoItemsAlServidor(activeBusId, {
        [item.codigo]: {
          ultimoKm: kmActual,
          fechaUltimo: today,
          tallerMecanico: 'Chofer (Mano de obra propia)',
          costoEstimado: 0,
        },
      });
    }

    saveOwnerExpenseToApi({
      id: expenseId,
      busId: activeBusId,
      category: 'OTROS',
      description: `[${item.codigo || 'MNT-RUTINA'}] ${item.nombre} (Km ${kmActual.toLocaleString()}) - Chofer [Mano de obra propia $0]`,
      provider: 'Chofer (Mano de obra propia)',
      totalAmount: 0,
      paidAmount: 0,
      pendingBalance: 0,
      paymentMethod: 'EFECTIVO',
      status: 'PAGADO',
      expenseDate: today,
      createdAt: new Date().toISOString(),
    }).catch(() => {});

    try {
      setHistorialParadas(getParadasPagoByBus(activeBusId));
    } catch {}

    window.dispatchEvent(new CustomEvent('rg_mantenimiento_actualizado', { detail: { busId: activeBusId } }));

    toast({
      title: '✓ Labor Propia Calibrada ($0)',
      description: `${item.nombre} calibrado hoy en ${kmActual.toLocaleString()} km.`,
      action: (
        <Button
          size="sm"
          variant="outline"
          onClick={() => handleDeshacerAsentamiento(item.id, prevUltimoKm, prevFechaUltimo, prevTaller, paradaId, expenseId)}
          className="h-7 px-2.5 text-[10px] font-black bg-white text-slate-900 border-slate-300 hover:bg-slate-100 cursor-pointer shadow-xs"
        >
          Deshacer
        </Button>
      ),
      duration: 5000,
    });
  };

  const handleDeshacerAsentamiento = (
    itemId: string,
    prevUltimoKm: number,
    prevFechaUltimo: string | undefined,
    prevTaller: string | undefined,
    paradaId: string,
    _expenseId: string
  ) => {
    const storageKey = `rg_mantenimientos_v2_${activeBusId}`;
    let fullList: MantenimientoBusItem[] = [];
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) fullList = JSON.parse(saved);
    } catch {}

    const restored = fullList.map(it =>
      it.id === itemId
        ? {
            ...it,
            ultimoKm: prevUltimoKm,
            fechaUltimo: prevFechaUltimo,
            tallerMecanico: prevTaller,
          }
        : it
    );
    localStorage.setItem(storageKey, JSON.stringify(restored));
    setItems(prev =>
      prev.map(it =>
        it.id === itemId
          ? {
              ...it,
              ultimoKm: prevUltimoKm,
              fechaUltimo: prevFechaUltimo,
              tallerMecanico: prevTaller,
            }
          : it
      )
    );

    try {
      const paradasGuardadas = getParadasPagoByBus(activeBusId);
      const filtradas = paradasGuardadas.filter(p => p.id !== paradaId);
      localStorage.setItem(`rg_paradas_pago_v1_${activeBusId}`, JSON.stringify(filtradas));
      setHistorialParadas(filtradas);
    } catch {}

    toast({
      title: '↺ Acción Deshecha',
      description: 'Se restauró el odómetro anterior del componente.',
    });
  };

  const handleCardClick = (tarea: (typeof tareasCalculadas)[0]) => {
    if (esLaborPropiaChofer(tarea.codigo)) {
      const busItem = items.find(it => it.id === tarea.id) || {
        id: tarea.id,
        catalogoId: tarea.id,
        codigo: tarea.codigo,
        nombre: tarea.nombre,
        categoria: tarea.categoria,
        intervaloKm: tarea.intervaloKm,
        ultimoKm: tarea.ultimoKm,
        fechaUltimo: tarea.fechaUltimo,
        tallerMecanico: tarea.tallerMecanico,
        asignadoChofer: tarea.asignadoChofer,
        activo: tarea.activo,
      };
      setItemRutinaModal(busItem);
    } else {
      const estacion = getEstacionNaturalItem(tarea.codigo);
      handleAbrirEstacionChofer(estacion, tarea.codigo);
    }
  };

  // Alternar ítem con 1 solo toque en fosa (soporta resolver cascada)
  const handleToggleItemChofer = (codigo: string) => {
    setEstacionChecksChofer(prev => {
      const nuevoValor = !prev[codigo];
      const actualizado = { ...prev, [codigo]: nuevoValor };

      // Si se activó mantenimiento mayor con cascada
      if (nuevoValor) {
        const activos = Object.keys(actualizado).filter(c => actualizado[c]);
        const resueltos = resolverCascadaEstacion(activos);
        resueltos.forEach(c => {
          actualizado[c] = true;
        });
      }
      return actualizado;
    });
  };

  // Asentar Parada de Taller: RESIDUO INMUTABLE -> Reset inmediato de odómetro a 0 km transcurridos
  const handleAsentarParadaChofer = async () => {
    if (!estacionSeleccionadaChofer) return;
    const config = ESTACIONES_SERVICIO_CONFIG[estacionSeleccionadaChofer];
    if (!config) return;

    const km = parseInt(estacionKmChofer, 10);
    if (isNaN(km) || km <= 0) {
      toast({
        title: 'Kilometraje inválido',
        description: 'Ingresa la lectura actual del tacómetro del autobús.',
        variant: 'destructive',
      });
      return;
    }

    const codigosMarcados = Object.keys(estacionChecksChofer).filter(c => estacionChecksChofer[c]);
    if (codigosMarcados.length === 0) {
      toast({
        title: 'Selecciona al menos un componente',
        description: 'Debes marcar las tareas que efectivamente se ejecutaron en el taller.',
        variant: 'destructive',
      });
      return;
    }

    const today = new Date().toISOString().split('T')[0];
    const storageKey = 'rg_mantenimientos_v2_' + activeBusId;
    const catalogo = getCatalogoMaestroGlobal();
    let fullList: MantenimientoBusItem[] = [];
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) fullList = JSON.parse(saved);
    } catch {}

    const tallerStr = estacionTallerChofer.trim() || config.nombre;
    const facturaDetalle = estacionFacturaChofer.trim() ? 'Fac: ' + estacionFacturaChofer.trim() : '';
    const tallerCompleto = facturaDetalle ? tallerStr + ' (' + facturaDetalle + ')' : tallerStr;

    const valorTotal = parseFloat(estacionCostoChofer) || 0;
    const costoPorItem = valorTotal > 0 ? Math.round((valorTotal / codigosMarcados.length) * 100) / 100 : 0;

    const kmTablero = km;
    let kmEfectivoServicio = kmTablero;
    let fechaEfectiva = today;
    let esRetro = false;

    if (estacionModoRetroactivoChofer) {
      const kmServ = parseInt(estacionKmServicioChofer, 10);
      if (isNaN(kmServ) || kmServ <= 0) {
        toast({
          title: 'Kilometraje histórico inválido',
          description: 'Ingresa el kilometraje en que se realizó el cambio en taller.',
          variant: 'destructive',
        });
        return;
      }
      if (kmServ > kmTablero) {
        toast({
          title: 'Kilometraje inconsistente',
          description: `El cambio (${kmServ.toLocaleString()} km) no puede ser mayor al odómetro actual (${kmTablero.toLocaleString()} km).`,
          variant: 'destructive',
        });
        return;
      }
      kmEfectivoServicio = kmServ;
      fechaEfectiva = estacionFechaServicioChofer || today;
      esRetro = kmServ < kmTablero || fechaEfectiva < today;
    }

    // CALIBRACIÓN MECÁNICA: Asigna el últimoKm del servicio (ej: 892491) y su fecha histórica
    codigosMarcados.forEach(cod => {
      const catItem = catalogo.find(c => c.codigo === cod);
      const index = fullList.findIndex(it => it.codigo === cod);
      if (index >= 0) {
        fullList[index] = {
          ...fullList[index],
          ultimoKm: kmEfectivoServicio,
          fechaUltimo: fechaEfectiva,
          tallerMecanico: tallerCompleto,
          costoEstimado: costoPorItem > 0 ? costoPorItem : fullList[index].costoEstimado,
        };
      } else {
        fullList.push({
          id: 'mbus-' + cod + '-' + Date.now(),
          catalogoId: catItem?.id || cod,
          codigo: cod,
          nombre: catItem?.nombre || cod,
          categoria: (catItem?.categoria as any) || 'MOTOR',
          intervaloKm: catItem?.intervaloKmOficial || 5000,
          ultimoKm: kmEfectivoServicio,
          fechaUltimo: fechaEfectiva,
          tallerMecanico: tallerCompleto,
          costoEstimado: costoPorItem,
          repuestoDetalle: catItem?.especificacionLubricanteRepuesto || '',
          asignadoChofer: true,
          activo: true,
        });
      }
    });

    localStorage.setItem(storageKey, JSON.stringify(fullList));

    // BLINDAJE DE AUTORIDAD: El odómetro oficial del autobús permanece inmutable ante mantenimientos del chofer.

    // Actualizar lista en pantalla del chofer
    setItems(fullList.filter(it => it.asignadoChofer && it.activo));

    // Registro técnico y financiero en Historial de Paradas (Soporta valor 0 y con costo)
    try {
      const paradaId = 'parada-' + Date.now();
      const expenseId = 'gasto-parada-' + Date.now();
      let paidAmount = 0;
      let pendingBalance = 0;
      let paymentMethod: PaymentMethod = 'EFECTIVO';
      let expenseStatus: 'PAGADO' | 'PENDIENTE' = 'PAGADO';
      let abonosList: PaymentAbono[] | undefined = undefined;
      let descripcionContable = '';

      if (valorTotal > 0) {
        if (pagadorChofer === 'AYUDANTE') {
          paidAmount = valorTotal;
          pendingBalance = 0;
          paymentMethod = 'EFECTIVO';
          expenseStatus = 'PAGADO';
          descripcionContable = 'Parada Técnica ' + config.nombre + ' [' + codigosMarcados.join(', ') + '] - Cubierto en Ruta por Ayudante';
        } else {
          if (socioModalidadChofer === 'TRANSFERENCIA_TOTAL') {
            paidAmount = valorTotal;
            pendingBalance = 0;
            paymentMethod = 'TRANSFERENCIA';
            expenseStatus = 'PAGADO';
            descripcionContable = 'Parada Técnica ' + config.nombre + ' [' + codigosMarcados.join(', ') + '] - Transferencia Socio 100%';
          } else if (socioModalidadChofer === 'TRANSFERENCIA_PARCIAL') {
            const abonoNum = parseFloat(socioAbonoChofer) || 0;
            paidAmount = Math.min(valorTotal, Math.max(0, abonoNum));
            pendingBalance = Math.max(0, Math.round((valorTotal - paidAmount) * 100) / 100);
            paymentMethod = 'TRANSFERENCIA';
            expenseStatus = pendingBalance <= 0 ? 'PAGADO' : 'PENDIENTE';
            descripcionContable = 'Parada Técnica ' + config.nombre + ' [' + codigosMarcados.join(', ') + '] - Anticipo Transferido ($' + paidAmount.toFixed(2) + ')';
            if (paidAmount > 0) {
              abonosList = [
                {
                  id: 'abono-' + Date.now(),
                  amount: paidAmount,
                  date: fechaEfectiva,
                  paymentMethod: 'TRANSFERENCIA',
                  comprobanteRef: estacionFacturaChofer.trim() ? 'Fac: ' + estacionFacturaChofer.trim() : undefined,
                  notes: 'Anticipo/Transferencia inicial del socio en parada técnica',
                  createdAt: new Date().toISOString(),
                },
              ];
            }
          } else if (socioModalidadChofer === 'CREDITO_FIADO') {
            paidAmount = 0;
            pendingBalance = valorTotal;
            paymentMethod = 'CREDITO_PENDIENTE';
            expenseStatus = 'PENDIENTE';
            descripcionContable = 'Parada Técnica ' + config.nombre + ' [' + codigosMarcados.join(', ') + '] - Crédito Total Fiado Taller';
          }
        }
      } else {
        descripcionContable = 'Parada Técnica ' + config.nombre + ' [' + codigosMarcados.join(', ') + '] - Mantenimiento sin costo / Garantía';
      }

      // Deducir nombres legibles de los ítems realizados
      const nombresItemsMarcados = codigosMarcados.map(cod => {
        const matched = catalogo.find(c => c.codigo === cod) || items.find(it => it.codigo === cod);
        return matched?.nombre || cod;
      });
      const detalleTextoEstacion = nombresItemsMarcados.join(', ');

      // 1. Guardar SIEMPRE en registro operativo de paradas VT (se refleja en Historial de Paradas del Chofer y Socio)
      saveParadaPago({
        id: paradaId,
        busId: activeBusId,
        disco,
        fecha: fechaEfectiva,
        estacionId: estacionSeleccionadaChofer,
        estacionNombre: config.nombre,
        taller: tallerStr,
        factura: estacionFacturaChofer.trim() || undefined,
        odometroKm: kmEfectivoServicio,
        odometroServicio: kmEfectivoServicio,
        odometroActualBus: kmTablero,
        esRetroactivo: esRetro,
        kmRodadosDesdeServicio: Math.max(0, kmTablero - kmEfectivoServicio),
        costoTotal: valorTotal,
        pagador: pagadorChofer,
        montoCubiertoAyudante: pagadorChofer === 'AYUDANTE' ? valorTotal : 0,
        descontadoEnVT: pagadorChofer === 'AYUDANTE' && fechaEfectiva < today ? true : false,
        socioModalidad: pagadorChofer === 'SOCIO' ? socioModalidadChofer : undefined,
        socioMontoTransferido: pagadorChofer === 'SOCIO' ? paidAmount : undefined,
        socioSaldoPendiente: pagadorChofer === 'SOCIO' ? pendingBalance : undefined,
        detalleTrabajo: `${config.nombre}: ${detalleTextoEstacion}`,
        itemsRealizados: nombresItemsMarcados,
        codigosMantenimiento: codigosMarcados,
        ownerExpenseId: expenseId,
        createdAt: new Date().toISOString(),
      });

      // Persistir estadoItems en nube para sincronizar entre dispositivos
      const estadoUpdatesEstacion: Record<string, EstadoMantenimientoItem> = {};
      codigosMarcados.forEach((cod) => {
        estadoUpdatesEstacion[cod] = {
          ultimoKm: kmEfectivoServicio,
          fechaUltimo: fechaEfectiva,
          tallerMecanico: tallerCompleto,
          costoEstimado: costoPorItem > 0 ? costoPorItem : undefined,
        };
      });
      pushEstadoItemsAlServidor(activeBusId, estadoUpdatesEstacion);

      // 2. Sincronizar en Base de Datos Central (soporta tanto costo > 0 como costo $0 de garantía)
      // BLINDAJE CONTABLE EXPERTO: Si el pagador fue el ayudante y la fecha es anterior a hoy,
      // el valor YA fue liquidado en ruta por el ayudante ese día histórico.
      // Se sincroniza en PostgreSQL como PAGADO (saldo pendiente = $0) para respaldar el historial en la nube
      // sin generar ninguna deuda por cobrar al socio ni alterar el arqueo del día de hoy.
      const esFechaAnteriorAyudante = pagadorChofer === 'AYUDANTE' && fechaEfectiva < today;
      const apiExpenseStatus = esFechaAnteriorAyudante ? 'PAGADO' : expenseStatus;
      const apiPaidAmount = esFechaAnteriorAyudante ? valorTotal : paidAmount;
      const apiPendingBalance = esFechaAnteriorAyudante ? 0 : pendingBalance;
      const apiPaymentMethod = esFechaAnteriorAyudante ? 'EFECTIVO' : paymentMethod;
      const descConKm = `${descripcionContable} (Km ${kmEfectivoServicio.toLocaleString()})`;
      const apiDescripcion = pagadorChofer === 'AYUDANTE'
        ? `${esFechaAnteriorAyudante ? `[HISTÓRICO RUTA LIQUIDADO ${fechaEfectiva}] ` : '[RUTA-AYUDANTE] '}${descConKm}`
        : descConKm;

      await saveOwnerExpenseToApi({
        id: expenseId,
        busId: activeBusId,
        category: getCategoriaContablePorEstacion(estacionSeleccionadaChofer) as any,
        totalAmount: valorTotal,
        paidAmount: apiPaidAmount,
        pendingBalance: apiPendingBalance,
        paymentMethod: apiPaymentMethod,
        status: apiExpenseStatus,
        expenseDate: fechaEfectiva,
        description: apiDescripcion,
        provider: tallerStr,
        comprobanteRef: estacionFacturaChofer.trim() ? 'Fac: ' + estacionFacturaChofer.trim() : undefined,
        abonos: abonosList,
        origenPago: pagadorChofer === 'AYUDANTE' ? 'AYUDANTE_RUTA' : 'SOCIO_DIRECTO',
        descontadoEnRuta: pagadorChofer === 'AYUDANTE',
        createdAt: new Date().toISOString(),
      }).then(res => {
        if (res.syncedToCloud) {
          toast({
            title: '☁️ Sincronizado en Base de Datos Central',
            description: esFechaAnteriorAyudante
              ? `Histórico de ruta respaldado en la nube con saldo $0 (sin deuda para el socio).`
              : `El mantenimiento en ${config.nombre} ha sido guardado exitosamente en la nube de RutaGo.`,
          });
        } else {
          toast({
            title: '📡 Guardado Local (Sin Conexión)',
            description: `Sin internet al asentar. La información está segura en el teléfono y se sincronizará a la base de datos automáticamente al recuperar la señal.`,
          });
        }
      }).catch(() => {
        toast({
          title: '📡 Guardado Local (Sin Conexión)',
          description: `Guardado localmente. Se sincronizará a la base de datos central cuando haya conexión estable.`,
        });
      });
    } catch (err) {
      console.error('Error registrando parada técnica:', err);
    }
    if (esRetro) {
      const rodados = Math.max(0, kmTablero - kmEfectivoServicio);
      toast({
        title: '⚡ Servicio Histórico Regularizado',
        description: `${codigosMarcados.length} componentes calibrados a ${kmEfectivoServicio.toLocaleString()} km (hace ${rodados.toLocaleString()} km rodados). Tablero se mantiene en ${kmTablero.toLocaleString()} km.`,
      });
    } else {
      toast({
        title: '⚡ Parada de Taller Asentada',
        description: `${codigosMarcados.length} componentes reseteados a 0 km recorridos en ${kmTablero.toLocaleString()} km (Bus ${disco}).`,
      });
    }
    setEstacionSeleccionadaChofer(null);
  };

  // Modal de Registro Rápido de Lubricadora (Combo)
  const [isComboModalOpen, setIsComboModalOpen] = useState(false);
  const [comboKm, setComboKm] = useState<string>('');
  const [comboModoRetroactivo, setComboModoRetroactivo] = useState<boolean>(false);
  const [comboKmServicio, setComboKmServicio] = useState<string>('');
  const [comboFechaServicio, setComboFechaServicio] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [comboFacturaValor, setComboFacturaValor] = useState<string>('');
  const [comboFacturaNum, setComboFacturaNum] = useState<string>('');
  const [comboTaller, setComboTaller] = useState<string>('Lubricadora Vilcabamba');
  const [comboPagador, setComboPagador] = useState<ParadaPagador>('AYUDANTE');
  const [comboSocioModalidad, setComboSocioModalidad] = useState<SocioModalidadPago>('TRANSFERENCIA_TOTAL');
  const [comboSocioAbono, setComboSocioAbono] = useState<string>('');
  const [comboChecks, setComboChecks] = useState({
    aceite: true,
    filtroAceite: true,
    trampaAgua: true,
    filtroCombustible: true,
    filtroAireSecundario: false, // Desmarcado por defecto según indicación del usuario
    filtroAirePrimario: false,   // Desmarcado por defecto según indicación del usuario
  });

  useEffect(() => {
    if (!isComboModalOpen || !comboFechaServicio) {
      setAyudanteKmRefCombo(null);
      return;
    }
    let cancelled = false;
    getBusOdometerForDate(disco, comboFechaServicio).then((res) => {
      if (!cancelled && res && res.kmFinal) {
        setAyudanteKmRefCombo({ date: res.date, kmFinal: res.kmFinal, esExacto: res.esExacto });
      } else if (!cancelled) {
        setAyudanteKmRefCombo(null);
      }
    });
    return () => { cancelled = true; };
  }, [isComboModalOpen, comboFechaServicio, disco]);

  const handleAbrirComboLubricadora = () => {
    setComboKm(kmActual.toString());
    setComboModoRetroactivo(false);
    setComboKmServicio(kmActual.toString());
    setComboFechaServicio(new Date().toISOString().split('T')[0]);
    setComboFacturaValor('');
    setComboFacturaNum('');
    setComboTaller('Lubricadora Vilcabamba');
    setComboPagador('AYUDANTE');
    setComboSocioModalidad('TRANSFERENCIA_TOTAL');
    setComboSocioAbono('');
    setComboChecks({
      aceite: true,
      filtroAceite: true,
      trampaAgua: true,
      filtroCombustible: true,
      filtroAireSecundario: false,
      filtroAirePrimario: false,
    });
    setIsComboModalOpen(true);
  };

  const comboConfigItems = [
    {
      key: 'aceite' as const,
      codigo: 'MNT-ACEITE-MOT',
      icono: '🛢️',
      nombre: 'Aceite de Motor (Fluido / Galones)',
      detalle: 'Recambio de aceite multigrado SAE 15W-40',
      esFiltroAire: false,
    },
    {
      key: 'filtroAceite' as const,
      codigo: 'MNT-FILT-ACEITE',
      icono: '🔘',
      nombre: 'Filtro de Aceite de Motor',
      detalle: 'Elemento de flujo pleno (C1314 / C5002)',
      esFiltroAire: false,
    },
    {
      key: 'trampaAgua' as const,
      codigo: 'MNT-FILT-TRAMPA',
      icono: '⛽',
      nombre: 'Filtro Separador / Trampa Combustible',
      detalle: 'Cartucho trampa de agua con purga (SF1307)',
      esFiltroAire: false,
    },
    {
      key: 'filtroCombustible' as const,
      codigo: 'MNT-FILT-DIESEL-SEC',
      icono: '⛽',
      nombre: 'Filtro de Combustible (Secundario)',
      detalle: 'Filtro diésel fino de micras (EF1802)',
      esFiltroAire: false,
    },
    {
      key: 'filtroAireSecundario' as const,
      codigo: 'MNT-FILT-AIRE-SEC',
      icono: '💨',
      nombre: 'Filtro Aire Pequeño',
      detalle: 'Cartucho interior de seguridad (~20,000 km / cada 4 cambios)',
      esFiltroAire: true,
    },
    {
      key: 'filtroAirePrimario' as const,
      codigo: 'MNT-FILT-AIRE-GRANDE',
      icono: '💨',
      nombre: 'Filtro Aire Grande',
      detalle: 'Cartucho exterior cilíndrico principal (~40,000 km / cada 8 cambios)',
      esFiltroAire: true,
    },
  ];

  const handleGuardarComboLubricadora = async () => {
    const km = parseInt(comboKm, 10);
    if (isNaN(km) || km <= 0) {
      toast({
        title: 'Kilometraje inválido',
        description: 'Ingresa la lectura actual que marca el tacómetro.',
        variant: 'destructive',
      });
      return;
    }

    const itemsSeleccionados = comboConfigItems.filter(ci => comboChecks[ci.key]);
    if (itemsSeleccionados.length === 0) {
      toast({
        title: 'Selecciona al menos un ítem',
        description: 'Debes marcar al menos una tarea realizada en la lubricadora.',
        variant: 'destructive',
      });
      return;
    }

    const today = new Date().toISOString().split('T')[0];
    const storageKey = `rg_mantenimientos_v2_${activeBusId}`;
    const catalogo = getCatalogoMaestroGlobal();

    let fullList: MantenimientoBusItem[] = [];
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) fullList = JSON.parse(saved);
    } catch {}

    const tallerStr = comboTaller.trim() || 'Lubricadora Vilcabamba';
    const facturaDetalle = comboFacturaNum.trim() ? `Fac: ${comboFacturaNum.trim()}` : '';
    const tallerCompleto = facturaDetalle ? `${tallerStr} (${facturaDetalle})` : tallerStr;

    const valorFactura = parseFloat(comboFacturaValor) || 0;
    const costoPorItem = valorFactura > 0 ? Math.round((valorFactura / itemsSeleccionados.length) * 100) / 100 : 0;

    const kmTablero = km;
    let kmEfectivoServicio = kmTablero;
    let fechaEfectiva = today;
    let esRetro = false;

    if (comboModoRetroactivo) {
      const kmServ = parseInt(comboKmServicio, 10);
      if (isNaN(kmServ) || kmServ <= 0) {
        toast({
          title: 'Kilometraje histórico inválido',
          description: 'Ingresa el kilometraje en que se realizó el cambio en lubricadora.',
          variant: 'destructive',
        });
        return;
      }
      if (kmServ > kmTablero) {
        toast({
          title: 'Kilometraje inconsistente',
          description: `El cambio (${kmServ.toLocaleString()} km) no puede ser mayor al odómetro actual (${kmTablero.toLocaleString()} km).`,
          variant: 'destructive',
        });
        return;
      }
      kmEfectivoServicio = kmServ;
      fechaEfectiva = comboFechaServicio || today;
      esRetro = kmServ < kmTablero || fechaEfectiva < today;
    }

    itemsSeleccionados.forEach(ci => {
      const index = fullList.findIndex(
        it =>
          it.codigo === ci.codigo ||
          it.nombre.toLowerCase().includes(ci.nombre.toLowerCase()) ||
          (ci.key === 'aceite' && (it.nombre.toLowerCase().includes('aceite') && !it.nombre.toLowerCase().includes('filtro'))) ||
          (ci.key === 'filtroAceite' && it.nombre.toLowerCase().includes('filtro') && it.nombre.toLowerCase().includes('aceite')) ||
          (ci.key === 'trampaAgua' && (it.nombre.toLowerCase().includes('trampa') || it.nombre.toLowerCase().includes('separador'))) ||
          (ci.key === 'filtroCombustible' && it.nombre.toLowerCase().includes('combustible') && it.nombre.toLowerCase().includes('secundario')) ||
          (ci.key === 'filtroAireSecundario' && (it.nombre.toLowerCase().includes('aire pequeño') || it.nombre.toLowerCase().includes('aire secundario'))) ||
          (ci.key === 'filtroAirePrimario' && (it.nombre.toLowerCase().includes('aire grande') || it.nombre.toLowerCase().includes('admisión principal')))
      );

      if (index >= 0) {
        fullList[index] = {
          ...fullList[index],
          ultimoKm: kmEfectivoServicio,
          fechaUltimo: fechaEfectiva,
          tallerMecanico: tallerCompleto,
          costoEstimado: costoPorItem > 0 ? costoPorItem : fullList[index].costoEstimado,
        };
      } else {
        const catItem =
          catalogo.find(c => c.codigo === ci.codigo) ||
          catalogo.find(c => c.nombre.toLowerCase().includes(ci.nombre.toLowerCase()));
        fullList.push({
          id: `mbus-${ci.codigo}-${Date.now()}`,
          catalogoId: catItem?.id || ci.codigo,
          codigo: ci.codigo,
          nombre: ci.nombre,
          categoria: (catItem?.categoria as any) || (ci.esFiltroAire ? 'SISTEMA_AIRE' : 'SISTEMA_COMBUSTIBLE'),
          intervaloKm:
            catItem?.intervaloKmOficial ||
            (ci.key === 'filtroAirePrimario' ? 40000 : ci.key === 'filtroAireSecundario' ? 20000 : 5000),
          ultimoKm: kmEfectivoServicio,
          fechaUltimo: fechaEfectiva,
          tallerMecanico: tallerCompleto,
          costoEstimado: costoPorItem,
          repuestoDetalle: catItem?.especificacionLubricanteRepuesto || ci.detalle,
          asignadoChofer: true,
          activo: true,
        });
      }
    });

    localStorage.setItem(storageKey, JSON.stringify(fullList));

    // BLINDAJE DE AUTORIDAD: El odómetro oficial del autobús permanece inmutable ante combos del chofer.

    // Actualizar lista local del widget
    setItems(fullList.filter(it => it.asignadoChofer && it.activo));

    // Registro técnico y financiero en Historial de Paradas (Soporta valor 0 y con costo)
    try {
      const paradaId = `parada-lubricadora-${Date.now()}`;
      const expenseId = `gasto-lubricadora-${Date.now()}`;
      let paidAmount = valorFactura;
      let pendingBalance = 0;
      let paymentMethod: PaymentMethod = 'EFECTIVO';
      let expenseStatus: 'PAGADO' | 'PENDIENTE' = 'PAGADO';
      let abonosList: any[] = [];

      if (valorFactura > 0) {
        if (comboPagador === 'AYUDANTE') {
          paidAmount = valorFactura;
          pendingBalance = 0;
          paymentMethod = 'EFECTIVO';
          expenseStatus = 'PAGADO';
        } else {
          paymentMethod = 'TRANSFERENCIA';
          if (comboSocioModalidad === 'TRANSFERENCIA_TOTAL') {
            paidAmount = valorFactura;
            pendingBalance = 0;
            expenseStatus = 'PAGADO';
          } else if (comboSocioModalidad === 'CREDITO_FIADO') {
            paidAmount = 0;
            pendingBalance = valorFactura;
            paymentMethod = 'CREDITO_PENDIENTE';
            expenseStatus = 'PENDIENTE';
          } else if (comboSocioModalidad === 'TRANSFERENCIA_PARCIAL') {
            const abono = parseFloat(comboSocioAbono) || 0;
            paidAmount = Math.min(valorFactura, Math.max(0, abono));
            pendingBalance = Math.max(0, valorFactura - paidAmount);
            paymentMethod = 'TRANSFERENCIA';
            expenseStatus = pendingBalance <= 0 ? 'PAGADO' : 'PENDIENTE';

            if (paidAmount > 0) {
              abonosList.push({
                id: `abono-init-${Date.now()}`,
                amount: paidAmount,
                date: fechaEfectiva,
                paymentMethod: 'TRANSFERENCIA',
                comprobanteRef: comboFacturaNum.trim() ? `Fac: ${comboFacturaNum.trim()}` : undefined,
                notes: 'Anticipo/Transferencia inicial del socio en parada de lubricadora',
                createdAt: new Date().toISOString(),
              });
            }
          }
        }
      }

      const nombresComboRapido = itemsSeleccionados.map(i => i.nombre);
      const codigosComboRapido = itemsSeleccionados.map(i => i.codigo);

      // 1. Guardar SIEMPRE en registro operativo de paradas VT (se refleja en Historial de Paradas del Chofer y Socio)
      saveParadaPago({
        id: paradaId,
        busId: activeBusId,
        disco,
        fecha: fechaEfectiva,
        estacionId: 'LUBRICADORA',
        estacionNombre: 'Lubricadora (Combo)',
        taller: tallerStr,
        factura: comboFacturaNum.trim() || undefined,
        odometroKm: kmEfectivoServicio,
        odometroServicio: kmEfectivoServicio,
        odometroActualBus: kmTablero,
        esRetroactivo: esRetro,
        kmRodadosDesdeServicio: Math.max(0, kmTablero - kmEfectivoServicio),
        costoTotal: valorFactura,
        pagador: comboPagador,
        montoCubiertoAyudante: comboPagador === 'AYUDANTE' ? valorFactura : 0,
        descontadoEnVT: comboPagador === 'AYUDANTE' && fechaEfectiva < today ? true : false,
        socioModalidad: comboPagador === 'SOCIO' ? comboSocioModalidad : undefined,
        socioMontoTransferido: comboPagador === 'SOCIO' ? paidAmount : undefined,
        socioSaldoPendiente: comboPagador === 'SOCIO' ? pendingBalance : undefined,
        detalleTrabajo: `Lubricadora: ${nombresComboRapido.join(', ')}`,
        itemsRealizados: nombresComboRapido,
        codigosMantenimiento: codigosComboRapido,
        ownerExpenseId: expenseId,
        createdAt: new Date().toISOString(),
      });

      // Persistir estadoItems en nube para sincronizar aceite y filtros entre PC y celular
      const estadoUpdatesLub: Record<string, EstadoMantenimientoItem> = {};
      codigosComboRapido.forEach((cod) => {
        estadoUpdatesLub[cod] = {
          ultimoKm: kmEfectivoServicio,
          fechaUltimo: fechaEfectiva,
          tallerMecanico: tallerCompleto,
          costoEstimado: costoPorItem > 0 ? costoPorItem : undefined,
        };
      });
      pushEstadoItemsAlServidor(activeBusId, estadoUpdatesLub);

      // 2. Sincronizar en Base de Datos Central (soporta tanto costo > 0 como costo $0 de garantía)
      // BLINDAJE CONTABLE EXPERTO: Si el pagador fue el ayudante y la fecha es anterior a hoy,
      // se sincroniza como PAGADO (saldo $0, [HISTÓRICO RUTA LIQUIDADO]) para respaldar el historial técnico
      // en la nube entre dispositivos sin descontar hoy ni duplicar al socio (isDirectOwnerExpense lo excluye).
      const esFechaAnteriorAyudante = comboPagador === 'AYUDANTE' && fechaEfectiva < today;
      const apiLubStatus = esFechaAnteriorAyudante ? 'PAGADO' : expenseStatus;
      const apiLubPaid = esFechaAnteriorAyudante ? valorFactura : paidAmount;
      const apiLubPending = esFechaAnteriorAyudante ? 0 : pendingBalance;
      const apiLubMethod = esFechaAnteriorAyudante ? 'EFECTIVO' : paymentMethod;
      const descBase = valorFactura > 0
        ? `Servicio Rápido Lubricadora [${itemsSeleccionados.map(i => i.nombre).join(', ')}] [${codigosComboRapido.join(', ')}] (Km ${kmEfectivoServicio.toLocaleString()})`
        : `Servicio Rápido Lubricadora [${itemsSeleccionados.map(i => i.nombre).join(', ')}] [${codigosComboRapido.join(', ')}] (Km ${kmEfectivoServicio.toLocaleString()}) - Mantenimiento sin costo / Garantía`;
      const descServicio = comboPagador === 'AYUDANTE'
        ? `${esFechaAnteriorAyudante ? `[HISTÓRICO RUTA LIQUIDADO ${fechaEfectiva}] ` : '[RUTA-AYUDANTE] '}${descBase}`
        : descBase;

      await saveOwnerExpenseToApi({
        id: expenseId,
        busId: activeBusId,
        category: 'ACEITES_FILTROS',
        description: descServicio,
        provider: tallerStr,
        totalAmount: valorFactura,
        paidAmount: apiLubPaid,
        pendingBalance: apiLubPending,
        paymentMethod: apiLubMethod,
        comprobanteRef: comboFacturaNum.trim() ? `Fac: ${comboFacturaNum.trim()}` : undefined,
        status: apiLubStatus,
        expenseDate: fechaEfectiva,
        abonos: abonosList,
        origenPago: comboPagador === 'AYUDANTE' ? 'AYUDANTE_RUTA' : 'SOCIO_DIRECTO',
        descontadoEnRuta: comboPagador === 'AYUDANTE',
        createdAt: new Date().toISOString(),
      }).then(res => {
        if (res.syncedToCloud) {
          toast({
            title: '☁️ Sincronizado en Base de Datos Central',
            description: esFechaAnteriorAyudante
              ? 'Histórico de lubricadora respaldado en la nube con saldo $0 (sin deuda para el socio).'
              : 'El cambio de lubricadora y filtros ha sido guardado exitosamente en la nube de RutaGo.',
          });
        } else {
          toast({
            title: '📡 Guardado Local (Sin Conexión)',
            description: 'Sin internet al asentar. La información está segura en el teléfono y se sincronizará a la base de datos automáticamente al recuperar la señal.',
          });
        }
      }).catch(() => {
        toast({
          title: '📡 Guardado Local (Sin Conexión)',
          description: 'Guardado localmente. Se sincronizará a la base de datos central cuando haya conexión estable.',
        });
      });
    } catch (err) {
      console.error('Error registrando servicio de lubricadora:', err);
    }
    if (esRetro) {
      const rodados = Math.max(0, kmTablero - kmEfectivoServicio);
      const restantes = Math.max(0, 5000 - rodados);
      toast({
        title: '⚡ Lubricadora Regularizada',
        description: `${itemsSeleccionados.length} componentes calibrados a ${kmEfectivoServicio.toLocaleString()} km (${restantes.toLocaleString()} km restantes). Tablero se mantiene en ${kmTablero.toLocaleString()} km.`,
      });
    } else {
      toast({
        title: '⚡ Servicio de Lubricadora Asentado',
        description: `${itemsSeleccionados.length} ítems asentados con éxito en ${kmTablero.toLocaleString()} km (Bus ${disco}).`,
      });
    }

    setIsComboModalOpen(false);
  };

  // FASE 3 (v3.60.12): Guardar Novedad / Arreglo Rápido Extraordinario Fuera de Catálogo
  const handleGuardarArregloRapido = async () => {
    const descTrim = arregloDescripcion.trim();
    if (!descTrim) {
      toast({
        title: 'Descripción requerida',
        description: 'Escribe brevemente qué arreglo o novedad se realizó (ej. Enlainar paquete delantero).',
        variant: 'destructive',
      });
      return;
    }

    const kmNum = parseInt(arregloKm || '', 10) || kmActual;
    const costoNum = Math.max(0, parseFloat(arregloCosto || '0') || 0);
    const tallerFinal = arregloTaller.trim() || 'Taller Particular';
    const facturaFinal = arregloFactura.trim();
    const today = new Date().toISOString().split('T')[0];
    const fechaFinal = arregloFecha.trim() || today;
    const esRetro = fechaFinal < today || (kmNum < kmActual);

    setArregloIsSaving(true);

    try {
      // BLINDAJE DE AUTORIDAD: El chofer no altera el odómetro oficial del autobús.

      const paradaId = `parada-arreglo-${Date.now()}`;
      const expenseId = `gasto-arreglo-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`;

      let paidAmount = 0;
      let pendingBalance = 0;
      let paymentMethod: PaymentMethod = 'EFECTIVO';
      let expenseStatus: 'PAGADO' | 'PENDIENTE' = 'PAGADO';
      let abonosList: PaymentAbono[] | undefined = undefined;

      if (costoNum > 0) {
        if (arregloPagador === 'AYUDANTE') {
          paidAmount = costoNum;
          pendingBalance = 0;
          paymentMethod = 'EFECTIVO';
          expenseStatus = 'PAGADO';
        } else {
          if (arregloSocioModalidad === 'TRANSFERENCIA_TOTAL') {
            paidAmount = costoNum;
            pendingBalance = 0;
            paymentMethod = 'TRANSFERENCIA';
            expenseStatus = 'PAGADO';
          } else if (arregloSocioModalidad === 'TRANSFERENCIA_PARCIAL') {
            const abonoNum = parseFloat(arregloSocioAbono || '0') || 0;
            paidAmount = Math.min(costoNum, Math.max(0, abonoNum));
            pendingBalance = Math.max(0, Math.round((costoNum - paidAmount) * 100) / 100);
            paymentMethod = 'TRANSFERENCIA';
            expenseStatus = pendingBalance <= 0 ? 'PAGADO' : 'PENDIENTE';
            if (paidAmount > 0) {
              abonosList = [
                {
                  id: `abono-${Date.now()}`,
                  amount: paidAmount,
                  date: fechaFinal,
                  paymentMethod: 'TRANSFERENCIA',
                  comprobanteRef: facturaFinal ? `Fac: ${facturaFinal}` : undefined,
                  notes: 'Anticipo/Transferencia inicial de socio en arreglo extraordinario',
                  createdAt: new Date().toISOString(),
                },
              ];
            }
          } else {
            // CREDITO_FIADO
            paidAmount = 0;
            pendingBalance = costoNum;
            paymentMethod = 'CREDITO_PENDIENTE';
            expenseStatus = 'PENDIENTE';
          }
        }
      }

      // Blindaje Contable: Si la fecha es de días anteriores y pagó el ayudante,
      // se marca descontadoEnVT = true para NO descontarle injustamente al ayudante de hoy en su Arqueo General
      const yaDescontado = arregloPagador === 'AYUDANTE' && fechaFinal < today;

      // Guardar en el historial operativo de paradas VT (se refleja en Chofer y Socio)
      saveParadaPago({
        id: paradaId,
        busId: activeBusId,
        disco,
        fecha: fechaFinal,
        estacionId: 'ARREGLO_EXTRAORDINARIO',
        estacionNombre: 'Arreglo / Novedad Extraordinaria',
        taller: tallerFinal,
        factura: facturaFinal || undefined,
        odometroKm: kmNum,
        odometroServicio: kmNum,
        odometroActualBus: Math.max(kmActual, kmNum),
        esRetroactivo: esRetro,
        kmRodadosDesdeServicio: Math.max(0, kmActual - kmNum),
        costoTotal: costoNum,
        pagador: costoNum === 0 ? 'CHOFER' : arregloPagador,
        montoCubiertoAyudante: arregloPagador === 'AYUDANTE' ? paidAmount : 0,
        descontadoEnVT: yaDescontado,
        socioModalidad: arregloPagador === 'SOCIO' ? arregloSocioModalidad : undefined,
        socioMontoTransferido: arregloPagador === 'SOCIO' ? paidAmount : undefined,
        socioSaldoPendiente: arregloPagador === 'SOCIO' ? pendingBalance : undefined,
        detalleTrabajo: descTrim,
        itemsRealizados: [descTrim],
        codigosMantenimiento: [],
        ownerExpenseId: expenseId,
        impresionesGenerales: arregloImpresiones.trim() || undefined,
        piezasRepuesto: arregloPiezas.filter((p) => p.descripcion.trim().length > 0),
        costoManoObra: parseFloat(arregloManoObra || '0') || undefined,
        createdAt: new Date().toISOString(),
      });

      // Sincronizar gasto contable con la base de datos central
      // BLINDAJE CONTABLE EXPERTO: Si el pagador fue el ayudante y la fecha es anterior a hoy,
      // el valor YA fue liquidado en ruta por el ayudante ese día histórico.
      // Se sincroniza en PostgreSQL como PAGADO (saldo pendiente = $0) para respaldar el historial en la nube
      // sin generar ninguna deuda por cobrar al socio ni alterar el arqueo del día de hoy.
      const esFechaAnteriorAyudante = arregloPagador === 'AYUDANTE' && fechaFinal < today;
      const apiStatus = esFechaAnteriorAyudante ? 'PAGADO' : expenseStatus;
      const apiPaid = esFechaAnteriorAyudante ? costoNum : paidAmount;
      const apiPending = esFechaAnteriorAyudante ? 0 : pendingBalance;
      const apiMethod = esFechaAnteriorAyudante ? 'EFECTIVO' : paymentMethod;

      const textoCategoria = (
        descTrim + ' ' + arregloPiezas.map((pz) => pz.descripcion).join(' ')
      ).toLowerCase();
      let categoriaArreglo: 'LLANTAS' | 'FRENOS_RODAJE' | 'ACEITES_FILTROS' | 'ELECTRICO' | 'MOTOR_CAJA_CORONA' | 'OTROS' = 'OTROS';
      if (/llanta|neum[aá]tic|reencauche|parchada|vulcaniz|alineaci/.test(textoCategoria)) {
        categoriaArreglo = 'LLANTAS';
      } else if (/zapata|freno|tambor|bocina|muelle|enlainar|rache/.test(textoCategoria)) {
        categoriaArreglo = 'FRENOS_RODAJE';
      } else if (/aceite|filtro|lubricador|trampa/.test(textoCategoria)) {
        categoriaArreglo = 'ACEITES_FILTROS';
      } else if (/foco|fusible|bater[ií]a|alternador|arrancador|el[eé]ctric|terminal/.test(textoCategoria)) {
        categoriaArreglo = 'ELECTRICO';
      } else if (/caja|corona|embrague|motor|turbo|escape|cruceta|selector|termostato|radiador/.test(textoCategoria)) {
        categoriaArreglo = 'MOTOR_CAJA_CORONA';
      }

      const descContable = costoNum > 0
        ? `${esFechaAnteriorAyudante ? `[HISTÓRICO RUTA LIQUIDADO ${fechaFinal}] ` : ''}Novedad / Arreglo: ${descTrim} (Km ${kmNum.toLocaleString()}) - ${tallerFinal}`
        : `${esFechaAnteriorAyudante ? `[HISTÓRICO RUTA LIQUIDADO ${fechaFinal}] ` : ''}Revisión / Garantía: ${descTrim} (Km ${kmNum.toLocaleString()}) - ${tallerFinal} [Sin costo / Chofer]`;

      await saveOwnerExpenseToApi({
        id: expenseId,
        busId: activeBusId,
        category: categoriaArreglo,
        totalAmount: costoNum,
        paidAmount: apiPaid,
        pendingBalance: apiPending,
        paymentMethod: apiMethod,
        status: apiStatus,
        expenseDate: fechaFinal,
        description: descContable,
        provider: tallerFinal,
        comprobanteRef: facturaFinal ? `Fac: ${facturaFinal}` : undefined,
        abonos: abonosList,
        origenPago: costoNum === 0 ? 'CHOFER' : (arregloPagador === 'AYUDANTE' ? 'AYUDANTE_RUTA' : 'SOCIO_DIRECTO'),
        descontadoEnRuta: arregloPagador === 'AYUDANTE',
        impresionesGenerales: arregloImpresiones.trim() || undefined,
        piezasRepuesto: arregloPiezas.filter((p) => p.descripcion.trim().length > 0),
        costoManoObra: parseFloat(arregloManoObra || '0') || undefined,
        duracionKmAnterior: arregloDurabilidadInfo?.duracionKm,
        diasDesdeAnterior: arregloDurabilidadInfo?.dias,
        alertaGarantia: arregloDurabilidadInfo?.alertaGarantia,
        createdAt: new Date().toISOString(),
      });

      // Refrescar historial en vivo
      setHistorialParadas(getParadasPagoByBus(activeBusId));

      toast({
        title: '✅ Arreglo Registrado con Éxito',
        description: `Se guardó "${descTrim}" (${fechaFinal}) a ${kmNum.toLocaleString()} km en el historial del bus.`,
      });

      setIsArregloModalOpen(false);
      setArregloDescripcion('');
      setArregloFecha(new Date().toISOString().split('T')[0]);
      setArregloTaller('');
      setArregloFactura('');
      setArregloCosto('');
      setArregloImpresiones('');
      setArregloPiezas([]);
      setArregloManoObra('');
    } catch (err) {
      console.error('Error guardando arreglo rápido:', err);
      toast({
        title: 'Error al registrar',
        description: 'Ocurrió un error guardando el arreglo. Inténtalo nuevamente.',
        variant: 'destructive',
      });
    } finally {
      setArregloIsSaving(false);
    }
  };

  // Helper de badges para categorías mecánicas
  const getCategoriaBadge = (categoria?: string) => {
    switch (categoria) {
      case 'MOTOR':
        return { label: 'Motor', icon: '🛢️', color: 'bg-amber-100 text-amber-900 border-amber-300' };
      case 'TRANSMISION':
        return { label: 'Transmisión', icon: '⚙️', color: 'bg-indigo-100 text-indigo-900 border-indigo-300' };
      case 'ADMISION_AIRE':
      case 'SISTEMA_AIRE':
        return { label: 'Aire / Admisión', icon: '💨', color: 'bg-cyan-100 text-cyan-900 border-cyan-300' };
      case 'RODAJE_SUSPENSION':
      case 'SUSPENSION':
        return { label: 'Rodaje / Chasis', icon: '🛞', color: 'bg-emerald-100 text-emerald-900 border-emerald-300' };
      case 'FRENOS_NEUMATICO':
      case 'FRENOS':
        return { label: 'Frenos', icon: '🛑', color: 'bg-rose-100 text-rose-900 border-rose-300' };
      default:
        return { label: 'General', icon: '🔧', color: 'bg-slate-100 text-slate-800 border-slate-300' };
    }
  };

  // Cálculos semafóricos con Priorización por Severidad Mecánica (Fase 1)
  const tareasCalculadas = useMemo(() => {
    const itemsFiltrados = filtroAlcance === 'CHOFER'
      ? items.filter(it => it.asignadoChofer && it.activo !== false)
      : items.filter(it => it.activo !== false);

    const list = itemsFiltrados.map(item => {
      const kmRecorridos = kmActual - item.ultimoKm;
      const kmRestantes = item.intervaloKm - kmRecorridos;
      const esVencido = kmRestantes <= 0;
      const esUrgente = kmRestantes > 0 && kmRestantes <= 800;
      const porcentaje = Math.min(100, Math.max(0, (kmRecorridos / item.intervaloKm) * 100));

      return {
        ...item,
        kmRecorridos,
        kmRestantes,
        esVencido,
        esUrgente,
        porcentaje,
      };
    });

    // PRIORIZACIÓN INTELIGENTE POR SEVERIDAD MECÁNICA:
    // 1º Vencidos (esVencido === true), con mayor km excedido primero
    // 2º Próximos / Urgentes (esUrgente === true), con menor km restante primero
    // 3º En Regla, con menor km restante primero (lo que está más próximo a vencer primero)
    const sorted = list.sort((a, b) => {
      // Prioridad 1: Vencidos primero
      if (a.esVencido && !b.esVencido) return -1;
      if (!a.esVencido && b.esVencido) return 1;

      // Si ambos están vencidos: el más excedido (menor kmRestantes negativo) va primero
      if (a.esVencido && b.esVencido) {
        return a.kmRestantes - b.kmRestantes;
      }

      // Prioridad 2: Urgentes (≤ 800 km)
      if (a.esUrgente && !b.esUrgente) return -1;
      if (!a.esUrgente && b.esUrgente) return 1;

      // Prioridad 3: En regla: el que tiene MENOR km restante va primero
      return a.kmRestantes - b.kmRestantes;
    });

    if (filtroSemaforo === 'VENCIDOS') {
      return sorted.filter(t => t.esVencido);
    }
    if (filtroSemaforo === 'POR_VENCER') {
      return sorted.filter(t => t.esUrgente);
    }
    if (filtroSemaforo === 'AL_DIA') {
      return sorted.filter(t => !t.esVencido && !t.esUrgente);
    }
    return sorted;
  }, [items, kmActual, filtroAlcance, filtroSemaforo]);

  const countVencidos = useMemo(() => {
    return items.filter(it => {
      const rest = it.intervaloKm - (kmActual - it.ultimoKm);
      return rest <= 0 && (filtroAlcance === 'CHOFER' ? it.asignadoChofer : true) && it.activo !== false;
    }).length;
  }, [items, kmActual, filtroAlcance]);

  const countPorVencer = useMemo(() => {
    return items.filter(it => {
      const rest = it.intervaloKm - (kmActual - it.ultimoKm);
      return rest > 0 && rest <= 800 && (filtroAlcance === 'CHOFER' ? it.asignadoChofer : true) && it.activo !== false;
    }).length;
  }, [items, kmActual, filtroAlcance]);

  const countAlDia = useMemo(() => {
    return items.filter(it => {
      const rest = it.intervaloKm - (kmActual - it.ultimoKm);
      return rest > 800 && (filtroAlcance === 'CHOFER' ? it.asignadoChofer : true) && it.activo !== false;
    }).length;
  }, [items, kmActual, filtroAlcance]);

  const criticosCount = countVencidos;
  const proximosCount = countPorVencer;

  const countChofer = useMemo(() => items.filter(it => it.asignadoChofer && it.activo !== false).length, [items]);
  const countTodos = useMemo(() => items.filter(it => it.activo !== false).length, [items]);

  // FASE 2 y 3: Filtrado Offline en memoria del Historial de Paradas con Pagador
  const paradasFiltradas = useMemo(() => {
    let list = filtrarParadasPagoOffline(historialParadas, busquedaHistorial, filtroEstacionHistorial);
    if (filtroPagadorHistorial === 'CHOFER') {
      list = list.filter(p => p.pagador === 'CHOFER' || p.costoTotal === 0 || (p.detalleTrabajo && p.detalleTrabajo.toLowerCase().includes('chofer')));
    } else if (filtroPagadorHistorial === 'AYUDANTE') {
      list = list.filter(p => p.pagador === 'AYUDANTE');
    } else if (filtroPagadorHistorial === 'SOCIO') {
      list = list.filter(p => p.pagador === 'SOCIO');
    }
    return list;
  }, [historialParadas, busquedaHistorial, filtroEstacionHistorial, filtroPagadorHistorial]);

  // FASE 3: Resumen Ejecutivo del Historial para la Zona del Pulgar
  const resumenHistorial = useMemo(() => {
    let totalInvertido = 0;
    let pagadoAyudante = 0;
    let pagadoSocio = 0;
    let pagadoChofer = 0;
    let countAyudante = 0;
    let countSocio = 0;
    let countChofer = 0;

    historialParadas.forEach(p => {
      const costo = p.costoTotal || 0;
      totalInvertido += costo;
      if (p.pagador === 'CHOFER' || p.costoTotal === 0 || (p.detalleTrabajo && p.detalleTrabajo.toLowerCase().includes('chofer'))) {
        pagadoChofer += costo;
        countChofer++;
      } else if (p.pagador === 'AYUDANTE') {
        pagadoAyudante += costo;
        countAyudante++;
      } else {
        pagadoSocio += costo;
        countSocio++;
      }
    });

    return {
      totalServicios: historialParadas.length,
      totalInvertido,
      pagadoAyudante,
      pagadoSocio,
      pagadoChofer,
      countAyudante,
      countSocio,
      countChofer,
    };
  }, [historialParadas]);

  // Si el módulo está apagado por el socio, no renderizar nada
  if (!getBusModuloMantenimientoActivo(activeBusId) || items.length === 0) return null;

  return (
    <div className="space-y-4">
        {/* ZONA 1: HERO CARD DEL CONDUCTOR (#053225 - PARIDAD CON AYUDANTE) */}
        <ChoferJornadaCard
          user={user || { id: 'chofer', rol: 'CONDUCTOR', nombre: 'Conductor' }}
          busNumero={disco}
          busId={activeBusId}
          kmActual={kmActual}
          onGoToMantenimiento={() => setMostrarDetalleRadar(prev => !prev)}
          onGoToHistory={onGoToHistory || onVerMas}
        />

        {/* ZONA 1.5: DISPONIBILIDAD DE TIEMPOS Y VENTANAS DEL TURNO */}
        <ChoferDisponibilidadCard
          busId={activeBusId}
          disco={disco}
          kmActual={kmActual}
          itemsMantenimiento={items}
          onAbrirEstacion={(estacionId, itemCodigo) => {
            handleAbrirEstacionChofer(estacionId, itemCodigo);
          }}
        />

        {/* ZONA 2: CUADRÍCULA TÁCTICA DEL CONDUCTOR (#053225 - 6 HERRAMIENTAS CLAVE) */}
        <div className="grid grid-cols-2 gap-3.5">
          {/* 1. 🛢️ Fosa / Lubricadora */}
          <button
            type="button"
            onClick={() => handleAbrirEstacionChofer('LUBRICADORA')}
            className="cursor-pointer bg-[#053225] hover:bg-[#073b2d] active:scale-[0.98] text-white rounded-3xl p-4 sm:p-5 text-left transition shadow-md flex flex-col justify-between min-h-[115px] border border-emerald-900/60 select-none"
          >
            <div className="w-9 h-9 rounded-2xl bg-white/10 flex items-center justify-center text-emerald-300">
              <Droplets className="w-5 h-5" />
            </div>
            <div>
              <span className="text-sm sm:text-base font-bold block leading-snug">Fosa / Lubricadora</span>
              <span className="text-[11px] text-emerald-200/90 font-medium">Aceite y filtros (5.000 KM)</span>
            </div>
          </button>

          {/* 2. 🚌 Mi Rutina Chofer ($0) */}
          <button
            type="button"
            onClick={() => handleAbrirEstacionChofer('CHOFER_RUTINA')}
            className="cursor-pointer bg-[#053225] hover:bg-[#073b2d] active:scale-[0.98] text-white rounded-3xl p-4 sm:p-5 text-left transition shadow-md flex flex-col justify-between min-h-[115px] border border-emerald-900/60 select-none"
          >
            <div className="w-9 h-9 rounded-2xl bg-white/10 flex items-center justify-center text-emerald-300">
              <UserCheck className="w-5 h-5" />
            </div>
            <div>
              <span className="text-sm sm:text-base font-bold block leading-snug">Mi Rutina Chofer</span>
              <span className="text-[11px] text-emerald-200/90 font-medium">Baterías, aire y engrase ($0)</span>
            </div>
          </button>

          {/* 3. 🔧 Arreglo en Ruta */}
          <button
            type="button"
            onClick={() => {
              setArregloDescripcion('');
              setArregloKm(kmActual.toString());
              setArregloTaller('');
              setArregloFactura('');
              setArregloCosto('');
              setArregloPagador('AYUDANTE');
              setArregloSocioModalidad('TRANSFERENCIA_TOTAL');
              setArregloSocioAbono('');
              setArregloFecha(new Date().toISOString().split('T')[0]);
              setArregloImpresiones('');
              setArregloPiezas([]);
              setArregloManoObra('');
              setIsArregloModalOpen(true);
            }}
            className="cursor-pointer bg-[#053225] hover:bg-[#073b2d] active:scale-[0.98] text-white rounded-3xl p-4 sm:p-5 text-left transition shadow-md flex flex-col justify-between min-h-[115px] border border-emerald-900/60 select-none"
          >
            <div className="w-9 h-9 rounded-2xl bg-white/10 flex items-center justify-center text-emerald-300">
              <Wrench className="w-5 h-5" />
            </div>
            <div>
              <span className="text-sm sm:text-base font-bold block leading-snug">Arreglo en Ruta</span>
              <span className="text-[11px] text-emerald-200/90 font-medium">Soldadura, mangueras...</span>
            </div>
          </button>

          {/* 4. 🛠️ Talleres de Flota */}
          <button
            type="button"
            onClick={() => setMostrarTalleresEspecializados(prev => !prev)}
            className="cursor-pointer bg-[#053225] hover:bg-[#073b2d] active:scale-[0.98] text-white rounded-3xl p-4 sm:p-5 text-left transition shadow-md flex flex-col justify-between min-h-[115px] border border-emerald-900/60 select-none"
          >
            <div className="w-9 h-9 rounded-2xl bg-white/10 flex items-center justify-center text-emerald-300">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <span className="text-sm sm:text-base font-bold block leading-snug">
                {mostrarTalleresEspecializados ? 'Cerrar Talleres' : 'Talleres de Flota'}
              </span>
              <span className="text-[11px] text-emerald-200/90 font-medium">Frenos, caja, suspensión</span>
            </div>
          </button>

          {/* 5. 📋 Historial de Mantenimientos */}
          <button
            type="button"
            onClick={() => {
              setIsHistorialModalOpen(true);
              ejecutarSincronizacionManual();
            }}
            className="cursor-pointer bg-[#053225] hover:bg-[#073b2d] active:scale-[0.98] text-white rounded-3xl p-4 sm:p-5 text-left transition shadow-md flex flex-col justify-between min-h-[115px] border border-emerald-900/60 select-none"
          >
            <div className="w-9 h-9 rounded-2xl bg-white/10 flex items-center justify-center text-emerald-300">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <span className="text-sm sm:text-base font-bold block leading-snug">Historial de Taller</span>
              <span className="text-[11px] text-emerald-200/90 font-medium">Todas las paradas del bus</span>
            </div>
          </button>

          {/* 6. 📑 Mis Vueltas */}
          <button
            type="button"
            onClick={onGoToHistory || onVerMas}
            className="cursor-pointer bg-[#053225] hover:bg-[#073b2d] active:scale-[0.98] text-white rounded-3xl p-4 sm:p-5 text-left transition shadow-md flex flex-col justify-between min-h-[115px] border border-emerald-900/60 select-none relative"
          >
            <div className="w-9 h-9 rounded-2xl bg-white/10 flex items-center justify-center text-emerald-300">
              <History className="w-5 h-5" />
            </div>
            {recordCount !== undefined && (
              <span className="absolute top-4 right-4 bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-xs font-black px-2 py-0.5 rounded-full">
                {recordCount}
              </span>
            )}
            <div>
              <span className="text-sm sm:text-base font-bold block leading-snug">Mis Vueltas</span>
              <span className="text-[11px] text-emerald-200/90 font-medium">Liquidaciones archivadas</span>
            </div>
          </button>
        </div>

          {/* Acordeón Colapsable Sutil para Talleres Especializados */}
          <div className="rounded-xl border border-slate-200 bg-white/90 overflow-hidden shadow-2xs">
            <button
              type="button"
              onClick={() => setMostrarTalleresEspecializados(prev => !prev)}
              className="w-full py-2 px-3 flex items-center justify-between text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer transition-colors"
            >
              <div className="flex items-center gap-2">
                <Wrench className="w-3.5 h-3.5 text-blue-600" />
                <span>Talleres Especializados (Caja, Motor, Frenos, Aire, Llantas, Electroauto)</span>
              </div>
              <span className="text-slate-500 text-[11px] font-black">
                {mostrarTalleresEspecializados ? '▲ Ocultar' : '▼ Ver Talleres'}
              </span>
            </button>

            {mostrarTalleresEspecializados && (
              <div className="p-2.5 pt-1 border-t border-slate-100 bg-slate-50/70 grid grid-cols-3 sm:grid-cols-6 gap-2 animate-in fade-in duration-150">
                {(['MNT_MAYOR', 'MOTOR_MECANICO', 'FRENOS_RUEDAS', 'ADMISION_AIRE', 'ALINEACION', 'ELECTROAUTO'] as EstacionServicioId[]).map(estId => {
                  const est = ESTACIONES_SERVICIO_CONFIG[estId];
                  if (!est) return null;
                  const comboUnidad = getComboUnidad(activeBusId, estId);
                  const nombresCortos: Record<string, string> = {
                    MNT_MAYOR: 'Caja y Corona',
                    MOTOR_MECANICO: 'Maestro Motor',
                    FRENOS_RUEDAS: 'Frenos / Ruedas',
                    ADMISION_AIRE: 'Admisión / Aire',
                    ALINEACION: 'Serviteca / Llantas',
                    ELECTROAUTO: 'Electroauto',
                    RADIADOR: 'Radiador / Coolant',
                  };
                  return (
                    <button
                      key={estId}
                      type="button"
                      onClick={() => handleAbrirEstacionChofer(estId)}
                      className="flex flex-col items-center justify-center p-2 rounded-xl bg-white hover:bg-blue-50 active:scale-95 border border-slate-200 hover:border-blue-300 transition-all cursor-pointer text-center group shadow-2xs"
                    >
                      <span className="text-xl mb-0.5 group-hover:scale-110 transition-transform">
                        {est.icono}
                      </span>
                      <span className="text-[10px] font-black text-slate-800 group-hover:text-blue-700 leading-tight truncate w-full">
                        {nombresCortos[estId] || est.nombre}
                      </span>
                      <span className="text-[9px] text-slate-400 font-semibold mt-0.5">
                        {comboUnidad.items.length} tareas
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

        {/* ACCESO MINIMALISTA PARA INSPECCIÓN COMPLETA DE COMPONENTES */}
        <div className="pt-1">
          <button
            type="button"
            onClick={() => setMostrarDetalleRadar(prev => !prev)}
            className="w-full py-2.5 px-4 rounded-2xl bg-slate-50 hover:bg-slate-100 border border-slate-200/90 text-xs font-bold text-slate-700 flex items-center justify-between transition cursor-pointer active:scale-[0.99]"
          >
            <div className="flex items-center gap-2">
              <Gauge className="w-4 h-4 text-emerald-800" />
              <span>Inspección Técnica de Componentes ({items.length})</span>
            </div>
            <span className="text-emerald-800 text-[11px] font-black">
              {mostrarDetalleRadar ? '▲ Ocultar Catálogo' : '▼ Ver Catálogo Detallado'}
            </span>
          </button>
        </div>

        {mostrarDetalleRadar && (
        /* ZONA 3: EL RADAR DE TAREAS MECÁNICAS */
        <div className="space-y-2 pt-0.5">
          {/* Selector de Alcance Ergonómico y Minimalista */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between px-1">
              <span className="text-[11px] font-black uppercase tracking-wider text-slate-500">
                Alcance de Inspección
              </span>
              <span className="text-[10px] font-bold text-slate-400 flex items-center gap-1">
                <span>{filtroAlcance === 'CHOFER' ? 'Fosa, engrase y filtros rápidos' : 'Catálogo completo (incluye taller)'}</span>
                <span className="text-slate-300">•</span>
                <span className="text-emerald-700 font-semibold bg-emerald-50 border border-emerald-200/60 px-1.5 py-0.2 rounded text-[9px]">~280 km/día</span>
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 p-1.5 bg-slate-100/90 rounded-2xl border border-slate-200/80 shadow-inner">
              <button
                type="button"
                onClick={() => setFiltroAlcance('CHOFER')}
                className={`p-2.5 rounded-xl transition-all flex flex-col items-center justify-center text-center cursor-pointer select-none ${
                  filtroAlcance === 'CHOFER'
                    ? 'bg-white text-slate-950 shadow-sm border border-slate-200 ring-1 ring-black/5'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <UserCheck className={`w-3.5 h-3.5 ${filtroAlcance === 'CHOFER' ? 'text-amber-600 font-bold' : 'text-slate-400'}`} />
                  <span className="text-xs font-black">Mi Rutina Chofer ({countChofer})</span>
                </div>
                <span className="text-[9.5px] font-semibold text-slate-500 mt-0.5">
                  Fosa, engrase y filtros de motor
                </span>
              </button>

              <button
                type="button"
                onClick={() => setFiltroAlcance('TODOS')}
                className={`p-2.5 rounded-xl transition-all flex flex-col items-center justify-center text-center cursor-pointer select-none ${
                  filtroAlcance === 'TODOS'
                    ? 'bg-white text-slate-950 shadow-sm border border-slate-200 ring-1 ring-black/5'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <Wrench className={`w-3.5 h-3.5 ${filtroAlcance === 'TODOS' ? 'text-blue-600 font-bold' : 'text-slate-400'}`} />
                  <span className="text-xs font-black">Todo el Bus ({countTodos})</span>
                </div>
                <span className="text-[9.5px] font-semibold text-slate-500 mt-0.5">
                  Incluye taller mayor del socio
                </span>
              </button>
            </div>
          </div>

          {/* Badge de Filtro de Semáforo Activo */}
          {filtroSemaforo !== 'TODOS' && (
            <div className="flex items-center justify-between px-2.5 py-1 rounded-xl bg-slate-100 border border-slate-200 text-xs">
              <span className="text-slate-600 font-bold flex items-center gap-1.5">
                <span>Filtrando por:</span>
                <strong className={
                  filtroSemaforo === 'VENCIDOS' ? 'text-rose-700 font-black' :
                  filtroSemaforo === 'POR_VENCER' ? 'text-amber-800 font-black' :
                  'text-emerald-700 font-black'
                }>
                  {filtroSemaforo === 'VENCIDOS' ? '🔴 Vencidos' :
                   filtroSemaforo === 'POR_VENCER' ? '🟡 Próximos' :
                   '🟢 Al Día'}
                </strong>
              </span>
              <button
                type="button"
                onClick={() => setFiltroSemaforo('TODOS')}
                className="text-[10px] font-black text-slate-500 hover:text-slate-900 px-1.5 py-0.5 rounded-md hover:bg-slate-200 cursor-pointer"
              >
                ✕ Mostrar Todos
              </button>
            </div>
          )}

          {/* Lista de tareas tipo semáforo */}
          <div className="space-y-2">
          {tareasCalculadas.length === 0 ? (
            <div className="text-center py-6 px-4 bg-slate-50/80 rounded-xl border border-dashed border-slate-300">
              <p className="text-xs font-bold text-slate-600">No hay tareas pendientes en este filtro</p>
              <p className="text-[10px] text-slate-400 mt-0.5">Todos los componentes se encuentran calibrados y al día.</p>
            </div>
          ) : (
            tareasCalculadas.map(tarea => {
              const catBadge = getCategoriaBadge(tarea.categoria);
              const esChoferRutina = esLaborPropiaChofer(tarea.codigo);
              return (
                <div
                  key={tarea.id}
                  onClick={() => handleCardClick(tarea)}
                  className={`p-3 rounded-2xl border transition-all cursor-pointer active:scale-[0.99] select-none hover:shadow-xs ${
                    tarea.esVencido
                      ? 'bg-rose-50/80 border-rose-300 shadow-xs ring-1 ring-rose-200'
                      : tarea.esUrgente
                      ? 'bg-amber-50/60 border-amber-300'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {/* Semáforo visual táctil */}
                        <span
                          className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                            tarea.esVencido
                              ? 'bg-rose-600 animate-ping'
                              : tarea.esUrgente
                              ? 'bg-amber-500'
                              : 'bg-emerald-500'
                          }`}
                        />
                        <h5 className="font-black text-xs text-slate-900 truncate">
                          {tarea.nombre}
                        </h5>
                        <span className={`text-[9px] font-black px-1.5 py-0.5 rounded-md border flex items-center gap-0.5 ${catBadge.color}`}>
                          <span>{catBadge.icon}</span>
                          <span>{catBadge.label}</span>
                        </span>
                        {esChoferRutina ? (
                          <span className="text-[9px] font-black px-1.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200">
                            🚌 Labor Chofer $0
                          </span>
                        ) : !tarea.asignadoChofer ? (
                          <span className="text-[9px] font-black px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-300">
                            🛠️ Taller/Socio
                          </span>
                        ) : null}
                      </div>

                      {/* Kilometraje, Alerta y Proyección Temporal en Días */}
                      <div className="flex items-center gap-1.5 flex-wrap pl-4 mt-0.5">
                        <p className="text-[10px] text-slate-500">
                          {tarea.esVencido ? (
                            <span className="text-rose-700 font-black">
                              ¡VENCIDO! Excedido por {Math.abs(tarea.kmRestantes).toLocaleString()} km
                            </span>
                          ) : tarea.esUrgente ? (
                            <span className="text-amber-800 font-black">
                              ⚠️ Urgente en ruta • Faltan {tarea.kmRestantes.toLocaleString()} km (de {tarea.intervaloKm.toLocaleString()} km)
                            </span>
                          ) : (
                            <span>
                              Faltan <strong className="text-slate-800">{tarea.kmRestantes.toLocaleString()} km</strong> (de {tarea.intervaloKm.toLocaleString()} km)
                            </span>
                          )}
                        </p>
                        {(() => {
                          const proy = calcularProyeccionTiempo(tarea.kmRestantes);
                          return (
                            <span className={`text-[9.5px] px-1.5 py-0.5 rounded-md border inline-flex items-center gap-1 ${proy.badgeClass}`}>
                              <span>⏱️</span>
                              <span>{proy.texto}</span>
                            </span>
                          );
                        })()}
                      </div>

                      {/* Consejos Tácticos de Ayuda Operativa (Copiloto) */}
                      {tarea.codigo === 'MNT-ACEITE-MOT' && tarea.kmRestantes <= 800 && (
                        <div className="ml-4 mt-1 text-[9.5px] text-amber-900 bg-amber-50/90 border border-amber-200/80 rounded-lg px-2 py-0.5 flex items-center gap-1 font-semibold">
                          <span>💡</span>
                          <span>Coordinar ~$75 de la caja de ruta con el ayudante para fosa</span>
                        </div>
                      )}
                      {esChoferRutina && tarea.kmRestantes <= 250 && (
                        <div className="ml-4 mt-1 text-[9.5px] text-indigo-900 bg-indigo-50/90 border border-indigo-200/80 rounded-lg px-2 py-0.5 flex items-center gap-1 font-semibold">
                          <span>🔧</span>
                          <span>Calibración rápida en patio con tu llave • Mano de obra propia $0</span>
                        </div>
                      )}
                      {!tarea.asignadoChofer && tarea.esUrgente && (
                        <div className="ml-4 mt-1 text-[9.5px] text-slate-700 bg-slate-100 border border-slate-200/80 rounded-lg px-2 py-0.5 flex items-center gap-1 font-medium">
                          <span>🛠️</span>
                          <span>Reparación de taller mayor: Notificar al socio para programar turno</span>
                        </div>
                      )}

                      {/* Historial Rápido del Componente a la Vista (Fase 2) */}
                      <div className="text-[10px] text-slate-500 font-medium flex items-center gap-1.5 flex-wrap mt-0.5 pl-4">
                        <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                        <span>
                          Último: <strong className="text-slate-700">{tarea.fechaUltimo || 'Sin registro'}</strong> ({tarea.ultimoKm.toLocaleString()} km)
                          {tarea.tallerMecanico ? ` en ${tarea.tallerMecanico}` : esChoferRutina ? ' (Mano de obra propia $0)' : ''}
                        </span>
                      </div>
                    </div>

                    {/* Botón contextual ergonómico */}
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleCardClick(tarea);
                      }}
                      className={`h-8 px-2.5 text-[10px] font-black rounded-xl shrink-0 border cursor-pointer active:scale-95 transition-all shadow-xs ${
                        tarea.esVencido
                          ? 'bg-rose-600 text-white border-rose-600 hover:bg-rose-700 shadow-rose-200'
                          : tarea.esUrgente
                          ? 'bg-amber-500 text-white border-amber-500 hover:bg-amber-600 shadow-amber-200'
                          : esChoferRutina
                          ? 'bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100'
                          : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      {esChoferRutina ? (
                        <>
                          <Check className="w-3 h-3 mr-1 text-indigo-600" />
                          <span>Calibrar $0</span>
                        </>
                      ) : tarea.esVencido ? (
                        <>
                          <Wrench className="w-3 h-3 mr-1" />
                          <span>Taller</span>
                        </>
                      ) : tarea.esUrgente ? (
                        <>
                          <AlertTriangle className="w-3 h-3 mr-1" />
                          <span>Atender</span>
                        </>
                      ) : (
                        <>
                          <Check className="w-3 h-3 mr-1 text-emerald-600" />
                          <span>Al Día</span>
                        </>
                      )}
                    </Button>
                  </div>

                  {/* Micro barra de progreso */}
                  <div className="w-full h-1.5 rounded-full bg-gray-100 overflow-hidden mt-2">
                    <div
                      className={`h-full rounded-full ${
                        tarea.esVencido
                          ? 'bg-rose-600'
                          : tarea.esUrgente
                          ? 'bg-amber-500'
                          : 'bg-emerald-500'
                      }`}
                      style={{ width: `${tarea.porcentaje}%` }}
                    />
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
      )}

      {onVerMas && (
          <div className="pt-1 flex justify-end">
            <button
              type="button"
              onClick={onVerMas}
              className="text-[11px] font-bold text-amber-900 hover:text-amber-950 flex items-center gap-1"
            >
              Ver ficha completa del Socio <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      

      {/* Micro-modal Bottom Sheet de 1 Toque para Labor Propia $0 del Chofer (FASE 2) */}
      {itemRutinaModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150">
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl p-5 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-700 text-lg">
                  🚌
                </div>
                <div>
                  <h4 className="text-sm font-black text-slate-900 leading-tight">Labor Propia de Chofer ($0)</h4>
                  <span className="text-[10px] text-indigo-700 font-bold">Mano de Obra Propia • Cero Fricción Contable</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setItemRutinaModal(null)}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-slate-50 rounded-xl p-3.5 border border-slate-200 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800">{itemRutinaModal.nombre}</span>
                <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800">
                  Cada {itemRutinaModal.intervaloKm.toLocaleString()} km
                </span>
              </div>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                ¿Realizaste tú mismo esta labor hoy en terminal o parada? Se actualizará el tacómetro a{' '}
                <strong className="text-slate-900 font-black">{kmActual.toLocaleString()} km</strong> sin generar gastos ficticios ni descontar dinero al socio.
              </p>
            </div>

            <div className="space-y-2 pt-1">
              <Button
                type="button"
                onClick={() => {
                  const item = itemRutinaModal;
                  setItemRutinaModal(null);
                  handleAsentarLaborPropiaChofer(item);
                }}
                className="w-full h-12 bg-indigo-600 hover:bg-indigo-700 text-white font-black text-sm rounded-xl shadow-md cursor-pointer active:scale-98 transition-all flex items-center justify-center gap-2"
              >
                <Check className="w-5 h-5" />
                <span>✓ Sí, calibrado $0 hoy</span>
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setItemRutinaModal(null)}
                className="w-full h-10 text-xs font-bold text-slate-500 hover:text-slate-800 rounded-xl cursor-pointer"
              >
                Cancelar
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Modal táctil rápido para el Chofer */}
      {modalItem && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full max-w-sm bg-white rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-4">
            <div className="border-b pb-2">
              <div className="flex items-center gap-2">
                <Badge className="bg-amber-500 text-slate-950 text-[10px] font-black">
                  Chofer Bus {disco}
                </Badge>
                <h4 className="font-black text-sm text-slate-900">Registrar Mantenimiento</h4>
              </div>
              <p className="text-xs text-slate-600 mt-1 font-bold">{modalItem.nombre}</p>
            </div>

            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label className="text-xs font-bold text-slate-700 block mb-1">
                    Fecha del Servicio *
                  </Label>
                  <Input
                    type="date"
                    value={registroFecha}
                    onChange={e => setRegistroFecha(e.target.value)}
                    className="h-10 rounded-xl text-xs font-bold bg-slate-50 border-slate-300"
                  />
                </div>
                <div>
                  <Label className="text-xs font-bold text-slate-700 block mb-1">
                    Km Tacómetro *
                  </Label>
                  <Input
                    type="number"
                    value={registroKm}
                    onChange={e => setRegistroKm(e.target.value)}
                    placeholder={kmActual.toString()}
                    className="h-10 rounded-xl text-sm font-black bg-slate-50 border-slate-300"
                  />
                </div>
              </div>
              {ayudanteKmRefModal?.kmFinal && (
                <div className="p-2 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900 flex items-center justify-between">
                  <span className="text-[11px] font-semibold">
                    📍 Ayudante en esa fecha ({ayudanteKmRefModal.date}): <strong>{ayudanteKmRefModal.kmFinal.toLocaleString()} km</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setRegistroKm(ayudanteKmRefModal.kmFinal!.toString())}
                    className="text-[10px] font-bold bg-white text-blue-800 px-2 py-0.5 rounded border border-blue-300 shadow-2xs hover:bg-blue-100 cursor-pointer"
                  >
                    Usar este km
                  </button>
                </div>
              )}
              {(() => {
                const kmNum = parseInt(registroKm, 10);
                if (ayudanteKmRefModal?.kmFinal && kmNum > 0) {
                  const diff = Math.abs(kmNum - ayudanteKmRefModal.kmFinal);
                  if (diff > 250) {
                    return (
                      <div className="p-2 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-[10px] leading-snug flex items-start gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                        <div>
                          <strong className="font-bold">Aviso de variación: </strong>
                          El ayudante registró {ayudanteKmRefModal.kmFinal.toLocaleString()} km ({diff.toLocaleString()} km de diferencia). Si hubo recorridos fuera de ruta o traslado a taller, puedes continuar.
                        </div>
                      </div>
                    );
                  }
                }
                return null;
              })()}

              <div>
                <Label className="text-xs font-bold text-slate-700 block mb-1">
                  Lugar o Taller (Opcional)
                </Label>
                <Input
                  value={registroTaller}
                  onChange={e => setRegistroTaller(e.target.value)}
                  placeholder="ej. Lubricadora Vilcabamba / Mecánica Central"
                  className="h-9 rounded-xl text-xs bg-slate-50 border-slate-300"
                />
              </div>

              <div>
                <Label className="text-xs font-bold text-slate-700 block mb-1">
                  Costo Pagado ($)
                </Label>
                <Input
                  type="number"
                  step="0.50"
                  value={registroCosto}
                  onChange={e => setRegistroCosto(e.target.value)}
                  placeholder="0.00"
                  className="h-10 rounded-xl text-sm font-black bg-slate-50 border-slate-300"
                />
              </div>

              <div>
                <Label className="text-xs font-bold text-slate-700 block mb-1.5">
                  ¿Quién asumió el pago?
                </Label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPagadorRegistroRapido('AYUDANTE')}
                    className={`py-2 px-2.5 rounded-xl text-[11px] font-black flex items-center justify-center gap-1.5 border transition cursor-pointer ${
                      pagadorRegistroRapido === 'AYUDANTE'
                        ? 'bg-emerald-800 text-white border-emerald-900 shadow-xs ring-1 ring-emerald-400'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <span>💵 Ayudante (Ruta)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPagadorRegistroRapido('SOCIO')}
                    className={`py-2 px-2.5 rounded-xl text-[11px] font-black flex items-center justify-center gap-1.5 border transition cursor-pointer ${
                      pagadorRegistroRapido === 'SOCIO'
                        ? 'bg-blue-800 text-white border-blue-900 shadow-xs ring-1 ring-blue-400'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <span>👤 Socio (Dueño)</span>
                  </button>
                </div>
                <p className="text-[10px] text-slate-500 mt-1">
                  {pagadorRegistroRapido === 'AYUDANTE'
                    ? '✓ Se descuenta de la producción del día en el arqueo.'
                    : '✓ Lo pagó el dueño con su propio dinero (no afecta caja del día).'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-2">
              <Button
                onClick={() => setModalItem(null)}
                variant="ghost"
                className="flex-1 h-11 rounded-xl text-gray-600 font-semibold text-xs"
              >
                Cancelar
              </Button>
              <Button
                onClick={handleGuardarRegistroChofer}
                className="flex-1 h-11 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs shadow-sm"
              >
                <Save className="w-4 h-4 mr-1" />
                Asentar Servicio
              </Button>
            </div>
          </div>
        </div>
      )}

            {/* FASE 2: MODAL EJECUCIÓN DE PARADA DE TALLER DEL CHOFER (ARQUITECTURA POR CARDS DE 3 BLOQUES) */}
      {estacionSeleccionadaChofer && (() => {
        const config = ESTACIONES_SERVICIO_CONFIG[estacionSeleccionadaChofer];
        if (!config) return null;
        const totalItems = estacionItemsChofer.length;
        const totalMarcados = Object.values(estacionChecksChofer).filter(Boolean).length;
        const isRuta = estacionSeleccionadaChofer === 'LUBRICADORA';

        return (
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200">
            <div className={`w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col max-h-[92vh] overflow-hidden border ${isRuta ? 'border-emerald-500/40' : 'border-blue-500/40'} animate-in slide-in-from-bottom duration-200`}>
              {/* CABECERA ERGONÓMICA CON CÓDIGO CROMÁTICO (Verde Ruta vs Azul Taller) */}
              <div className={`p-4 ${isRuta ? 'bg-gradient-to-r from-emerald-950 via-slate-900 to-slate-900 border-b border-emerald-500/30' : 'bg-gradient-to-r from-blue-950 via-slate-900 to-slate-900 border-b border-blue-500/30'} text-white flex items-center justify-between shrink-0 shadow-md`}>
                <div className="flex items-center gap-2.5">
                  <div className={`w-10 h-10 rounded-2xl ${isRuta ? 'bg-emerald-500 text-slate-950' : 'bg-blue-600 text-white'} flex items-center justify-center text-xl shadow-xs font-black`}>
                    {config.icono}
                  </div>
                  <div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h3 className="text-base font-black text-white leading-tight">
                        {config.nombre}
                      </h3>
                      <Badge className={`text-[10px] font-black border-0 ${isRuta ? 'bg-emerald-400/20 text-emerald-300' : 'bg-blue-400/20 text-blue-300'}`}>
                        {isRuta ? '🟢 EN RUTA' : '🔵 TALLER'}
                      </Badge>
                      <Badge className="bg-white/10 text-slate-200 border-0 text-[10px] font-black">
                        Bus {disco}
                      </Badge>
                    </div>
                    <p className={`text-[11px] font-medium leading-tight mt-0.5 ${isRuta ? 'text-emerald-300/80' : 'text-blue-300/80'}`}>
                      {isRuta
                        ? 'Servicio rápido en carretera • Receta oficial autorizada por el Socio'
                        : 'Taller Especializado • Receta oficial autorizada por el Socio'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEstacionSeleccionadaChofer(null)}
                  className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-300 hover:text-white transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* CONTENIDO PRINCIPAL SCROLLABLE (3 CARDS MODULARES) */}
              <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-3.5">
                {/* 🔵 CARD 1: TACÓMETRO Y FECHA (Lectura de Tablero) */}
                <div className={`p-3.5 rounded-2xl border ${isRuta ? 'bg-emerald-50/50 border-emerald-500/30' : 'bg-blue-50/50 border-blue-500/30'} shadow-2xs space-y-2.5`}>
                  <div className="flex items-center justify-between">
                    <Label className={`text-xs font-black flex items-center gap-1.5 ${isRuta ? 'text-emerald-950' : 'text-blue-950'}`}>
                      <Gauge className={`w-4 h-4 ${isRuta ? 'text-emerald-700' : 'text-blue-700'}`} />
                      Tacómetro del Tablero (Km)
                    </Label>
                    <span className={`text-[10px] font-extrabold uppercase tracking-tight px-2 py-0.5 rounded-full ${isRuta ? 'bg-emerald-200/80 text-emerald-900' : 'bg-blue-200/80 text-blue-900'}`}>
                      Lectura Obligatoria
                    </span>
                  </div>

                  <div className="relative">
                    <Input
                      type="number"
                      value={estacionKmChofer}
                      onChange={e => {
                        setEstacionKmChofer(e.target.value);
                        if (!estacionModoRetroactivoChofer) {
                          setEstacionKmServicioChofer(e.target.value);
                        }
                      }}
                      placeholder={kmActual.toString()}
                      className={`h-11 rounded-xl text-lg font-black bg-white pr-12 text-slate-900 ${isRuta ? 'border-emerald-300 focus:border-emerald-500' : 'border-blue-300 focus:border-blue-500'}`}
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-extrabold text-slate-500">
                      KM
                    </span>
                  </div>

                  {/* Enlace sutil no invasivo anti-fricción */}
                  <div className="pt-0.5 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => {
                        const nuevoModo = !estacionModoRetroactivoChofer;
                        setEstacionModoRetroactivoChofer(nuevoModo);
                        if (nuevoModo && (!estacionKmServicioChofer || estacionKmServicioChofer === estacionKmChofer)) {
                          setEstacionKmServicioChofer(estacionKmChofer || kmActual.toString());
                        }
                      }}
                      className={`text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors ${isRuta ? 'text-emerald-900 hover:text-emerald-950' : 'text-blue-900 hover:text-blue-950'}`}
                    >
                      <span>⏱️ ¿Se realizó antes?</span>
                      <span className={`underline underline-offset-2 ${isRuta ? 'decoration-emerald-600' : 'decoration-blue-600'}`}>
                        {estacionModoRetroactivoChofer ? "Ocultar regularización (Hoy)" : "Toca aquí para regularizar fecha o km"}
                      </span>
                    </button>
                  </div>

                  {/* Bloque desplegable de Regularización Retroactiva */}
                  {estacionModoRetroactivoChofer && (() => {
                    const odoBus = parseInt(estacionKmChofer, 10) || kmActual;
                    const odoServicio = parseInt(estacionKmServicioChofer, 10) || 0;
                    const calculo = calcularDesgasteRegularizacion(odoBus, odoServicio, 5000);

                    return (
                      <div className={`mt-2 pt-2.5 border-t ${isRuta ? 'border-emerald-200' : 'border-blue-200'} space-y-2.5 animate-in fade-in slide-in-from-top-1 duration-200`}>
                        <div className="flex items-center justify-between">
                          <span className={`text-[10px] font-black uppercase tracking-wider flex items-center gap-1 ${isRuta ? 'text-emerald-950' : 'text-blue-950'}`}>
                            <Calendar className={`w-3 h-3 ${isRuta ? 'text-emerald-700' : 'text-blue-700'}`} /> Regularizar Servicio Anterior
                          </span>
                          <Badge className={`text-[9px] font-black ${isRuta ? 'bg-emerald-200 text-emerald-900 border-emerald-300' : 'bg-blue-200 text-blue-900 border-blue-300'}`}>
                            Cálculo en Vivo
                          </Badge>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <Label className="text-[10px] font-black text-slate-700 block mb-1">
                              Km al momento del cambio *
                            </Label>
                            <Input
                              type="number"
                              value={estacionKmServicioChofer}
                              onChange={e => setEstacionKmServicioChofer(e.target.value)}
                              placeholder="ej. 892491"
                              className={`h-9 rounded-xl text-xs font-black bg-white ${isRuta ? 'border-emerald-300' : 'border-blue-300'}`}
                            />
                          </div>
                          <div>
                            <Label className="text-[10px] font-black text-slate-700 block mb-1">
                              Fecha del servicio *
                            </Label>
                            <Input
                              type="date"
                              value={estacionFechaServicioChofer}
                              onChange={e => setEstacionFechaServicioChofer(e.target.value)}
                              className={`h-9 rounded-xl text-xs font-bold bg-white ${isRuta ? 'border-emerald-300' : 'border-blue-300'}`}
                            />
                          </div>
                        </div>
                        {ayudanteKmRefEstacion?.kmFinal && (
                          <div className="p-2 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900 flex items-center justify-between">
                            <span className="text-[11px] font-semibold">
                              📍 Ayudante en esa fecha ({ayudanteKmRefEstacion.date}): <strong>{ayudanteKmRefEstacion.kmFinal.toLocaleString()} km</strong>
                            </span>
                            <button
                              type="button"
                              onClick={() => setEstacionKmServicioChofer(ayudanteKmRefEstacion.kmFinal!.toString())}
                              className="text-[10px] font-bold bg-white text-blue-800 px-2 py-0.5 rounded border border-blue-300 shadow-2xs hover:bg-blue-100 cursor-pointer"
                            >
                              Usar este km
                            </button>
                          </div>
                        )}
                        {(() => {
                          const kmNum = parseInt(estacionKmServicioChofer, 10);
                          if (ayudanteKmRefEstacion?.kmFinal && kmNum > 0) {
                            const diff = Math.abs(kmNum - ayudanteKmRefEstacion.kmFinal);
                            if (diff > 250) {
                              return (
                                <div className="p-2 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-[10px] leading-snug flex items-start gap-1.5">
                                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                                  <div>
                                    <strong className="font-bold">Aviso de variación: </strong>
                                    El ayudante registró {ayudanteKmRefEstacion.kmFinal.toLocaleString()} km ({diff.toLocaleString()} km de diferencia). Si hubo recorridos fuera de ruta o traslado a taller, puedes continuar.
                                  </div>
                                </div>
                              );
                            }
                          }
                          return null;
                        })()}

                        {/* Tarjeta de Cálculo en Vivo y Candado de Seguridad */}
                        {odoServicio > 0 && (
                          <div
                            className={
                              "p-2.5 rounded-xl border text-xs leading-relaxed " +
                              (calculo.esInvalido
                                ? "bg-rose-50 border-rose-300 text-rose-900 font-bold"
                                : calculo.esVencido
                                ? "bg-amber-100 border-amber-400 text-amber-950"
                                : "bg-emerald-50 border-emerald-300 text-emerald-950")
                            }
                          >
                            {calculo.esInvalido ? (
                              <div className="flex items-start gap-1.5">
                                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                                <div>
                                  <p className="font-black text-[11px] text-rose-800">Kilometraje Inválido</p>
                                  <p className="text-[10px] text-rose-700 font-medium">{calculo.mensajeError}</p>
                                </div>
                              </div>
                            ) : (
                              <div className="space-y-1">
                                <div className="flex items-center justify-between font-black text-[11px]">
                                  <span className="flex items-center gap-1 text-emerald-800">
                                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                    ✓ Hace {calculo.kmRodados.toLocaleString()} km
                                  </span>
                                  <span className="text-emerald-900 bg-emerald-200/80 px-2 py-0.5 rounded-full text-[10px]">
                                    Restan {calculo.kmRestantes.toLocaleString()} km ({calculo.porcentajeRestante}%)
                                  </span>
                                </div>
                                <p className="text-[10px] text-slate-600 font-medium">
                                  • El odómetro del autobús se mantendrá en <strong>{odoBus.toLocaleString()} km</strong>
                                </p>
                                {calculo.advertencia && (
                                  <p className="text-[10px] text-amber-800 font-bold mt-1">
                                    {calculo.advertencia}
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  <p className={`text-[10px] font-medium leading-tight ${isRuta ? 'text-emerald-900' : 'text-blue-900'}`}>
                    {estacionModoRetroactivoChofer
                      ? "Los componentes seleccionados se calibrarán al kilometraje histórico ingresado."
                      : "Al guardar, todos los componentes marcados se resetearán inmediatamente a 0 km recorridos."}
                  </p>
                </div>

                {/* 📋 CARD 2: TAREAS Y REPUESTOS DE RECETA (Grid Responsive de Micro-Cards) */}
                <div className={`p-3.5 rounded-2xl border ${isRuta ? 'bg-slate-50/80 border-emerald-500/25' : 'bg-slate-50/80 border-blue-500/25'} shadow-2xs space-y-2.5`}>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                      <span>📋</span> Tareas de Receta ({totalMarcados} de {totalItems})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const todos = totalMarcados === totalItems;
                        const nuevoMap: Record<string, boolean> = {};
                        estacionItemsChofer.forEach(it => {
                          nuevoMap[it.codigo] = !todos;
                        });
                        setEstacionChecksChofer(nuevoMap);
                      }}
                      className={`text-[11px] font-bold cursor-pointer transition-colors ${isRuta ? 'text-emerald-700 hover:text-emerald-900' : 'text-blue-700 hover:text-blue-900'}`}
                    >
                      {totalMarcados === totalItems ? 'Desmarcar todos' : 'Marcar todos'}
                    </button>
                  </div>

                  {/* Lista de Tareas en 1 Sola Columna para Legibilidad Total de Nombres */}
                  <div className="flex flex-col gap-2 max-h-64 overflow-y-auto p-1">
                    {estacionItemsChofer.map(it => {
                      const estaActivo = !!estacionChecksChofer[it.codigo];
                      return (
                        <div
                          key={it.codigo}
                          onClick={() => handleToggleItemChofer(it.codigo)}
                          className={`min-h-[50px] p-2.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-3 select-none active:scale-[0.99] ${
                            estaActivo
                              ? isRuta
                                ? 'bg-emerald-50 border-emerald-400 text-emerald-950 ring-1 ring-emerald-400/40 shadow-2xs'
                                : 'bg-blue-50 border-blue-400 text-blue-950 ring-1 ring-blue-400/40 shadow-2xs'
                              : 'bg-white border-slate-200 text-slate-500 opacity-70 hover:opacity-100 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <div
                              className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 border transition-all ${
                                estaActivo
                                  ? isRuta
                                    ? 'bg-emerald-600 border-emerald-600 text-white'
                                    : 'bg-blue-600 border-blue-600 text-white'
                                  : 'border-slate-300 bg-white'
                              }`}
                            >
                              {estaActivo && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                            </div>
                            <div className="min-w-0 flex-1">
                              <span className={`text-xs font-bold block leading-snug break-words ${estaActivo ? 'text-slate-900' : 'text-slate-700'}`}>
                                {it.nombre}
                              </span>
                              <span className="text-[10px] text-slate-500 block leading-tight mt-0.5 font-medium">
                                {it.intervaloKm.toLocaleString()} km {it.opcionalTexto ? '• ' + it.opcionalTexto : ''}
                              </span>
                            </div>
                          </div>

                          {it.preMarcado ? (
                            <Badge className={`text-[9px] py-0.5 px-2 font-bold shrink-0 border-0 ${isRuta ? 'bg-emerald-100 text-emerald-900' : 'bg-blue-100 text-blue-900'}`}>
                              Receta Socio
                            </Badge>
                          ) : (
                            <Badge className="bg-slate-100 text-slate-600 border-0 text-[9px] py-0.5 px-2 font-medium shrink-0">
                              Extra Fosa
                            </Badge>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* 🧾 CARD 3: COSTO, COMPROBANTE Y PAGADOR (Grid Simétrico) */}
                <div className={`p-3.5 rounded-2xl border ${isRuta ? 'bg-slate-50 border-emerald-500/25' : 'bg-slate-50 border-blue-500/25'} shadow-2xs space-y-3`}>
                  <div className="flex items-center justify-between pb-1 border-b border-slate-200">
                    <Label className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                      <span>🧾</span>
                      Comprobante y Costo del Servicio
                    </Label>
                    <span className="text-[10px] font-bold text-slate-500 bg-slate-200/70 px-2 py-0.5 rounded-full">
                      Opcional
                    </span>
                  </div>

                  {/* Fila 1: Inputs Simétricos 2 Columnas */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <Label className="text-[11px] font-bold text-slate-700 block mb-1">
                        Total Factura / Nota ($)
                      </Label>
                      <Input
                        type="number"
                        step="0.01"
                        value={estacionCostoChofer}
                        onChange={e => setEstacionCostoChofer(e.target.value)}
                        placeholder="0.00"
                        className={`h-10 rounded-xl text-xs bg-white border-slate-300 font-black shadow-2xs ${isRuta ? 'text-emerald-800 focus:border-emerald-500' : 'text-blue-800 focus:border-blue-500'}`}
                      />
                    </div>
                    <div>
                      <Label className="text-[11px] font-bold text-slate-700 block mb-1">
                        Nº Factura / Comprobante
                      </Label>
                      <Input
                        value={estacionFacturaChofer}
                        onChange={e => setEstacionFacturaChofer(e.target.value)}
                        placeholder="ej. 001-002-1458"
                        className="h-10 rounded-xl text-xs bg-white border-slate-300 shadow-2xs"
                      />
                    </div>
                  </div>

                  <div>
                    <Label className="text-[11px] font-bold text-slate-700 block mb-1">
                      Taller / Lugar de Servicio
                    </Label>
                    <Input
                      value={estacionTallerChofer}
                      onChange={e => setEstacionTallerChofer(e.target.value)}
                      placeholder="Nombre del taller o lubricadora"
                      className="h-9 rounded-xl text-xs bg-white border-slate-300 shadow-2xs"
                    />
                  </div>

                  {/* Fila 2: Selección Simétrica de Pagador */}
                  <div className="space-y-2 pt-1 border-t border-slate-200">
                    {/* Alerta inteligente de Fecha Anterior */}
                    {(() => {
                      const today = new Date().toISOString().split('T')[0];
                      const fechaServicio = estacionModoRetroactivoChofer ? (estacionFechaServicioChofer || today) : today;
                      const esFechaAnterior = fechaServicio < today;

                      if (esFechaAnterior && pagadorChofer === 'AYUDANTE') {
                        return (
                          <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-400/40 text-amber-900 text-xs flex items-start gap-2 animate-in fade-in duration-150">
                            <span className="text-base shrink-0">🛡️</span>
                            <div className="space-y-0.5">
                              <p className="font-black text-[11px] leading-tight text-amber-950">
                                Mantenimiento de fecha anterior ({fechaServicio})
                              </p>
                              <p className="text-[10px] text-amber-800 leading-tight">
                                Solo se registrarán los datos del mantenimiento porque esos valores ya los pagó el ayudante el día del mantenimiento. No se descontará en el arqueo de hoy ni se duplicará al socio.
                              </p>
                            </div>
                          </div>
                        );
                      }
                      return null;
                    })()}

                    <div className="flex items-center justify-between">
                      <Label className="text-[11px] font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                        <span>💳</span>
                        ¿Quién cubre este valor?
                      </Label>
                      {(parseFloat(estacionCostoChofer) || 0) > 0 && (
                        <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${isRuta ? 'bg-emerald-100 text-emerald-800' : 'bg-blue-100 text-blue-800'}`}>
                          ${(parseFloat(estacionCostoChofer) || 0).toFixed(2)}
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      {/* Opción A: Descontar en caja del ayudante */}
                      {(() => {
                        const today = new Date().toISOString().split('T')[0];
                        const fechaServicio = estacionModoRetroactivoChofer ? (estacionFechaServicioChofer || today) : today;
                        const esFechaAnterior = fechaServicio < today;

                        return (
                          <button
                            type="button"
                            onClick={() => setPagadorChofer('AYUDANTE')}
                            className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between min-h-[64px] ${
                              pagadorChofer === 'AYUDANTE'
                                ? 'bg-amber-500/15 border-amber-500 text-amber-950 font-black ring-1 ring-amber-500 shadow-2xs'
                                : 'bg-white border-slate-200 text-slate-700 font-bold hover:bg-slate-100/60'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <span className="font-black text-xs flex items-center gap-1">
                                <span>🚌</span> {esFechaAnterior ? 'Pagó Ayudante (Ruta)' : 'Descontar en caja ayudante'}
                              </span>
                            </div>
                            <p className="text-[10px] text-slate-500 leading-tight">
                              {esFechaAnterior
                                ? 'Solo se registrarán los datos del mantenimiento porque esos valores ya los pagó el ayudante el día del mantenimiento.'
                                : 'Se liquida en caja hoy con el arqueo del viaje.'}
                            </p>
                          </button>
                        );
                      })()}

                      {/* Opción B: Paga Socio (Taller) */}
                      <button
                        type="button"
                        onClick={() => setPagadorChofer('SOCIO')}
                        className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between min-h-[64px] ${
                          pagadorChofer === 'SOCIO'
                            ? 'bg-blue-600/15 border-blue-600 text-blue-950 font-black ring-1 ring-blue-600 shadow-2xs'
                            : 'bg-white border-slate-200 text-slate-700 font-bold hover:bg-slate-100/60'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 mb-1">
                          <span className="font-black text-xs flex items-center gap-1">
                            <span>👤</span> Paga Socio (Taller)
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-500 leading-tight">
                          Transferencia o crédito directo del dueño.
                        </p>
                      </button>
                    </div>

                    {/* Si PAGA EL SOCIO: Modalidades Simétricas */}
                    {pagadorChofer === 'SOCIO' && (
                      <div className="bg-blue-50/70 border border-blue-200 rounded-2xl p-3 space-y-2 animate-in fade-in duration-150">
                        <Label className="text-[10px] font-black text-blue-950 uppercase tracking-wider block">
                          Modalidad acordada con el Socio:
                        </Label>

                        <div className="grid grid-cols-3 gap-1.5">
                          {/* Transfiere Todo */}
                          <button
                            type="button"
                            onClick={() => {
                              setSocioModalidadChofer('TRANSFERENCIA_TOTAL');
                              setSocioAbonoChofer('');
                            }}
                            className={`p-2 rounded-xl border text-center transition-all cursor-pointer flex flex-col items-center justify-center min-h-[52px] ${
                              socioModalidadChofer === 'TRANSFERENCIA_TOTAL'
                                ? 'bg-emerald-600 border-emerald-700 text-white font-black shadow-xs'
                                : 'bg-white border-slate-200 text-slate-700 font-bold hover:bg-slate-50'
                            }`}
                          >
                            <span className="text-[10px] uppercase block">Transfiere Todo</span>
                            <span className="text-xs font-black block mt-0.5">
                              {'$' + (parseFloat(estacionCostoChofer) || 0).toFixed(2)}
                            </span>
                          </button>

                          {/* Transfiere una Parte */}
                          <button
                            type="button"
                            onClick={() => {
                              setSocioModalidadChofer('TRANSFERENCIA_PARCIAL');
                              if (!socioAbonoChofer) {
                                const total = parseFloat(estacionCostoChofer) || 0;
                                setSocioAbonoChofer(total > 0 ? (Math.round((total / 2) * 100) / 100).toString() : '');
                              }
                            }}
                            className={`p-2 rounded-xl border text-center transition-all cursor-pointer flex flex-col items-center justify-center min-h-[52px] ${
                              socioModalidadChofer === 'TRANSFERENCIA_PARCIAL'
                                ? 'bg-amber-500 border-amber-600 text-slate-950 font-black shadow-xs'
                                : 'bg-white border-slate-200 text-slate-700 font-bold hover:bg-slate-50'
                            }`}
                          >
                            <span className="text-[10px] uppercase block">Una Parte</span>
                            <span className="text-[11px] block mt-0.5">Anticipo + Saldo</span>
                          </button>

                          {/* Saca Fiado */}
                          <button
                            type="button"
                            onClick={() => {
                              setSocioModalidadChofer('CREDITO_FIADO');
                              setSocioAbonoChofer('0');
                            }}
                            className={`p-2 rounded-xl border text-center transition-all cursor-pointer flex flex-col items-center justify-center min-h-[52px] ${
                              socioModalidadChofer === 'CREDITO_FIADO'
                                ? 'bg-rose-600 border-rose-700 text-white font-black shadow-xs'
                                : 'bg-white border-slate-200 text-slate-700 font-bold hover:bg-slate-50'
                            }`}
                          >
                            <span className="text-[10px] uppercase block">Saca Fiado</span>
                            <span className="text-xs font-black block mt-0.5">$0 Hoy</span>
                          </button>
                        </div>

                        {/* Detalle si es pago parcial */}
                        {socioModalidadChofer === 'TRANSFERENCIA_PARCIAL' && (
                          <div className="pt-2 border-t border-blue-200 space-y-1.5">
                            <div className="flex items-center gap-2">
                              <Label className="text-[10px] font-bold text-blue-950 shrink-0">
                                Monto transferido por el socio hoy ($):
                              </Label>
                              <Input
                                type="number"
                                step="0.01"
                                value={socioAbonoChofer}
                                onChange={e => setSocioAbonoChofer(e.target.value)}
                                placeholder="0.00"
                                className="h-8 rounded-lg text-xs bg-white border-blue-300 font-black text-amber-900"
                              />
                            </div>
                            {(() => {
                              const total = parseFloat(estacionCostoChofer) || 0;
                              const abono = parseFloat(socioAbonoChofer) || 0;
                              const saldo = Math.max(0, total - abono);
                              return (
                                <div className="flex items-center justify-between text-[11px] bg-white/90 p-2 rounded-xl border border-blue-200">
                                  <span className="text-emerald-700 font-bold">Transferido: ${abono.toFixed(2)}</span>
                                  <span className="text-amber-800 font-black">Saldo Deuda Taller: ${saldo.toFixed(2)}</span>
                                </div>
                              );
                            })()}
                          </div>
                        )}

                        {socioModalidadChofer === 'TRANSFERENCIA_TOTAL' && (
                          <p className="text-[10px] text-emerald-800 bg-emerald-100/80 p-1.5 rounded-lg text-center font-bold">
                            ✓ Transferencia completa por ${(parseFloat(estacionCostoChofer) || 0).toFixed(2)}. Gasto liquidado.
                          </p>
                        )}

                        {socioModalidadChofer === 'CREDITO_FIADO' && (
                          <p className="text-[10px] text-rose-800 bg-rose-100/80 p-1.5 rounded-lg text-center font-bold">
                            ⚠️ Deuda completa por ${(parseFloat(estacionCostoChofer) || 0).toFixed(2)} asentada a crédito pendiente.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* BOTONERA FIJA AL PULGAR (Sticky Bottom Zero Fricción) */}
              <div className="shrink-0 p-3 sm:p-4 bg-white/95 backdrop-blur-xs border-t border-slate-200 flex items-center gap-2 shadow-lg">
                <Button
                  type="button"
                  onClick={() => setEstacionSeleccionadaChofer(null)}
                  variant="ghost"
                  className="h-12 px-4 rounded-xl text-slate-600 font-bold text-xs cursor-pointer hover:bg-slate-100"
                >
                  Cancelar
                </Button>

                {(() => {
                  const odoBus = parseInt(estacionKmChofer, 10) || kmActual;
                  const odoServicio = parseInt(estacionKmServicioChofer, 10) || 0;
                  const esInvalido = estacionModoRetroactivoChofer && (odoServicio > odoBus || odoServicio <= 0);
                  const calculo = estacionModoRetroactivoChofer ? calcularDesgasteRegularizacion(odoBus, odoServicio, 5000) : null;

                  return (
                    <Button
                      type="button"
                      disabled={esInvalido}
                      onClick={handleAsentarParadaChofer}
                      className={`flex-1 h-12 rounded-xl font-black text-xs shadow-md flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                        esInvalido
                          ? "bg-rose-300 text-rose-800 cursor-not-allowed"
                          : isRuta
                          ? "bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-600/25"
                          : "bg-blue-600 hover:bg-blue-700 text-white shadow-blue-600/25"
                      }`}
                    >
                      {esInvalido ? (
                        <>
                          <AlertTriangle className="w-4 h-4 text-rose-700" />
                          Km Mayor al Tablero (Bloqueado)
                        </>
                      ) : estacionModoRetroactivoChofer && calculo && !calculo.esInvalido ? (
                        <>
                          <Save className="w-4 h-4" />
                          Calibrar a {calculo.kmRestantes.toLocaleString()} km Restantes
                        </>
                      ) : (
                        <>
                          <Save className="w-4 h-4" />
                          Asentar {isRuta ? 'Parada en Ruta' : 'Mantenimiento de Taller'} ({totalMarcados} tarea{totalMarcados === 1 ? '' : 's'})
                        </>
                      )}
                    </Button>
                  );
                })()}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modal: REGISTRO RÁPIDO DE LUBRICADORA */}
      {isComboModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200">
          <div className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-4 max-h-[92vh] overflow-y-auto">
            {/* Cabecera del Modal */}
            <div className="flex items-start justify-between border-b pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center font-black shadow-xs">
                  <Zap className="w-5 h-5 fill-slate-950" />
                </div>
                <div>
                  <div className="flex items-center gap-1.5">
                    <h3 className="font-black text-sm text-slate-900 uppercase tracking-tight">
                      Registro Rápido de Lubricadora
                    </h3>
                    <Badge className="bg-amber-100 text-amber-900 border-amber-300 text-[9px] px-1.5 py-0 font-extrabold">
                      Bus {disco}
                    </Badge>
                  </div>
                  <p className="text-[11px] text-slate-500 font-medium">
                    Asentamiento rápido en ruta para el Chofer
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsComboModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Tacómetro / Odómetro actual */}
            <div className="bg-amber-50/70 p-3 rounded-2xl border border-amber-200 space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                  <Gauge className="w-3.5 h-3.5 text-amber-700" />
                  Odómetro actual del Tacómetro *
                </Label>
                <span className="text-[10px] text-amber-900 font-bold bg-amber-200/80 px-2 py-0.5 rounded-full">
                  Lectura en Tablero
                </span>
              </div>
              <div className="relative">
                <Input
                  type="number"
                  value={comboKm}
                  onChange={e => {
                    setComboKm(e.target.value);
                    if (!comboModoRetroactivo) {
                      setComboKmServicio(e.target.value);
                    }
                  }}
                  placeholder="ej. 893485"
                  className="h-11 rounded-xl text-lg font-black bg-white border-amber-300 pr-12 text-slate-900"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-extrabold text-slate-500">
                  KM
                </span>
              </div>

              {/* Enlace sutil no invasivo anti-fricción */}
              <div className="pt-0.5 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => {
                    const nuevoModo = !comboModoRetroactivo;
                    setComboModoRetroactivo(nuevoModo);
                    if (nuevoModo && (!comboKmServicio || comboKmServicio === comboKm)) {
                      setComboKmServicio(comboKm || kmActual.toString());
                    }
                  }}
                  className="text-[11px] font-bold text-amber-900 hover:text-amber-950 flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <span>⏱️ ¿Se realizó antes?</span>
                  <span className="underline decoration-amber-600 underline-offset-2">
                    {comboModoRetroactivo ? "Ocultar regularización (Hoy)" : "Toca aquí para regularizar fecha o km"}
                  </span>
                </button>
              </div>

              {/* Bloque desplegable de Regularización Retroactiva */}
              {comboModoRetroactivo && (() => {
                const odoBus = parseInt(comboKm, 10) || kmActual;
                const odoServicio = parseInt(comboKmServicio, 10) || 0;
                const calculo = calcularDesgasteRegularizacion(odoBus, odoServicio, 5000);

                return (
                  <div className="mt-2 pt-2.5 border-t border-amber-300/60 space-y-2.5 animate-in fade-in slide-in-from-top-1 duration-200">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-black uppercase tracking-wider text-amber-950 flex items-center gap-1">
                        <Calendar className="w-3 h-3 text-amber-700" /> Regularizar Servicio Anterior
                      </span>
                      <Badge className="bg-amber-200 text-amber-900 border-amber-300 text-[9px] font-black">
                        Cálculo en Vivo
                      </Badge>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <Label className="text-[10px] font-black text-slate-700 block mb-1">
                          Km al momento del cambio *
                        </Label>
                        <Input
                          type="number"
                          value={comboKmServicio}
                          onChange={e => setComboKmServicio(e.target.value)}
                          placeholder="ej. 892491"
                          className="h-9 rounded-xl text-xs font-black bg-white border-amber-300"
                        />
                      </div>
                      <div>
                        <Label className="text-[10px] font-black text-slate-700 block mb-1">
                          Fecha del servicio *
                        </Label>
                        <Input
                          type="date"
                          value={comboFechaServicio}
                          onChange={e => setComboFechaServicio(e.target.value)}
                          className="h-9 rounded-xl text-xs font-bold bg-white border-amber-300"
                        />
                      </div>
                    </div>
                    {ayudanteKmRefCombo?.kmFinal && (
                      <div className="p-2 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900 flex items-center justify-between">
                        <span className="text-[11px] font-semibold">
                          📍 Ayudante en esa fecha ({ayudanteKmRefCombo.date}): <strong>{ayudanteKmRefCombo.kmFinal.toLocaleString()} km</strong>
                        </span>
                        <button
                          type="button"
                          onClick={() => setComboKmServicio(ayudanteKmRefCombo.kmFinal!.toString())}
                          className="text-[10px] font-bold bg-white text-blue-800 px-2 py-0.5 rounded border border-blue-300 shadow-2xs hover:bg-blue-100 cursor-pointer"
                        >
                          Usar este km
                        </button>
                      </div>
                    )}
                    {(() => {
                      const kmNum = parseInt(comboKmServicio, 10);
                      if (ayudanteKmRefCombo?.kmFinal && kmNum > 0) {
                        const diff = Math.abs(kmNum - ayudanteKmRefCombo.kmFinal);
                        if (diff > 250) {
                          return (
                            <div className="p-2 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-[10px] leading-snug flex items-start gap-1.5">
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                              <div>
                                <strong className="font-bold">Aviso de variación: </strong>
                                El ayudante registró {ayudanteKmRefCombo.kmFinal.toLocaleString()} km ({diff.toLocaleString()} km de diferencia). Si hubo recorridos fuera de ruta o traslado a taller, puedes continuar.
                              </div>
                            </div>
                          );
                        }
                      }
                      return null;
                    })()}

                    {/* Tarjeta de Cálculo en Vivo y Candado de Seguridad */}
                    {odoServicio > 0 && (
                      <div
                        className={
                          "p-2.5 rounded-xl border text-xs leading-relaxed " +
                          (calculo.esInvalido
                            ? "bg-rose-50 border-rose-300 text-rose-900 font-bold"
                            : calculo.esVencido
                            ? "bg-amber-100 border-amber-400 text-amber-950"
                            : "bg-emerald-50 border-emerald-300 text-emerald-950")
                        }
                      >
                        {calculo.esInvalido ? (
                          <div className="flex items-start gap-1.5">
                            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                            <div>
                              <p className="font-black text-[11px] text-rose-800">Kilometraje Inválido</p>
                              <p className="text-[10px] text-rose-700 font-medium">{calculo.mensajeError}</p>
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-1">
                            <div className="flex items-center justify-between font-black text-[11px]">
                              <span className="flex items-center gap-1 text-emerald-800">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                ✓ Hace {calculo.kmRodados.toLocaleString()} km
                              </span>
                              <span className="text-emerald-900 bg-emerald-200/80 px-2 py-0.5 rounded-full text-[10px]">
                                Restan {calculo.kmRestantes.toLocaleString()} km ({calculo.porcentajeRestante}%)
                              </span>
                            </div>
                            <p className="text-[10px] text-slate-600 font-medium">
                              • El odómetro del autobús se mantendrá en <strong>{odoBus.toLocaleString()} km</strong>
                            </p>
                            {calculo.advertencia && (
                              <p className="text-[10px] text-amber-800 font-bold mt-1">
                                {calculo.advertencia}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
            {/* Checklist: ¿Qué se realizó en este servicio? */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black text-slate-900 uppercase tracking-tight">
                  ¿Qué se realizó en este servicio?
                </span>
                <span className="text-[10px] text-slate-500 font-medium">
                  Toca para marcar/desmarcar
                </span>
              </div>

              {/* Lista de Ítems */}
              <div className="space-y-1.5">
                {comboConfigItems.map(ci => {
                  const isChecked = comboChecks[ci.key];

                  return (
                    <div key={ci.key}>
                      {/* Separador visual antes de los filtros de aire */}
                      {ci.key === 'filtroAireSecundario' && (
                        <div className="pt-2 pb-1 flex items-center justify-between">
                          <span className="text-[10px] font-black text-sky-900 uppercase tracking-wider flex items-center gap-1">
                            <Wind className="w-3 h-3 text-sky-600" /> Filtros de Aire (Opcionales)
                          </span>
                          <Badge variant="outline" className="text-[9px] text-sky-700 border-sky-300 bg-sky-50 px-1.5 py-0 font-bold">
                            Desmarcados por defecto
                          </Badge>
                        </div>
                      )}

                      <div
                        onClick={() =>
                          setComboChecks(prev => ({
                            ...prev,
                            [ci.key]: !prev[ci.key],
                          }))
                        }
                        className={`p-2.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-2.5 select-none ${
                          isChecked
                            ? ci.esFiltroAire
                              ? 'bg-sky-50/90 border-sky-400 shadow-xs ring-1 ring-sky-300/60'
                              : 'bg-emerald-50/90 border-emerald-400 shadow-xs ring-1 ring-emerald-300/60'
                            : 'bg-slate-50/80 border-slate-200 hover:bg-slate-100/70 text-slate-500'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <div
                            className={`w-6 h-6 rounded-lg flex items-center justify-center font-black text-xs shrink-0 transition-all ${
                              isChecked
                                ? ci.esFiltroAire
                                  ? 'bg-sky-600 text-white'
                                  : 'bg-emerald-600 text-white'
                                : 'bg-white border-2 border-slate-300 text-transparent'
                            }`}
                          >
                            <Check className="w-4 h-4 stroke-[3]" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs">{ci.icono}</span>
                              <h5
                                className={`text-xs font-black truncate ${
                                  isChecked
                                    ? ci.esFiltroAire
                                      ? 'text-sky-950'
                                      : 'text-emerald-950'
                                    : 'text-slate-600'
                                }`}
                              >
                                {ci.nombre}
                              </h5>
                            </div>
                            <p className="text-[10px] text-slate-500 truncate mt-0.5">
                              {ci.detalle}
                            </p>
                          </div>
                        </div>

                        <Badge
                          className={`text-[9px] px-1.5 py-0 font-bold shrink-0 ${
                            isChecked
                              ? ci.esFiltroAire
                                ? 'bg-sky-200 text-sky-900 border-sky-300'
                                : 'bg-emerald-200 text-emerald-900 border-emerald-300'
                              : 'bg-slate-200 text-slate-600 border-slate-300'
                          }`}
                        >
                          {isChecked ? 'Incluido' : 'Omitido'}
                        </Badge>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Guía explicativa para el chofer */}
              <p className="text-[10px] text-slate-500 bg-slate-100 p-2 rounded-xl leading-relaxed">
                ℹ️ <strong>Regla Operativa:</strong> Los 4 ítems estándar de lubricadora vienen
                pre-marcados. Los 2 filtros de aire están <strong>desmarcados</strong>; márcalos con un
                toque si fueron reemplazados en este servicio.
              </p>
            </div>

            {/* Datos opcionales de comprobante / costo */}
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 space-y-2.5 mt-2">
              <div className="flex items-center justify-between pb-1 border-b border-slate-200/80">
                <Label className="text-[11px] font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                  <span>🧾</span>
                  Comprobante y Costo
                </Label>
                <span className="text-[10px] font-bold text-slate-500 bg-slate-200/60 px-2 py-0.5 rounded-full">
                  Opcional
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label className="text-[11px] font-bold text-slate-700 block mb-1">
                    Valor Factura ($)
                  </Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={comboFacturaValor}
                    onChange={e => setComboFacturaValor(e.target.value)}
                    placeholder="ej. 175.50"
                    className="h-9 rounded-xl text-xs bg-white border-slate-300 font-bold text-emerald-800"
                  />
                </div>
                <div>
                  <Label className="text-[11px] font-bold text-slate-700 block mb-1">
                    Nº Factura / Nota
                  </Label>
                  <Input
                    value={comboFacturaNum}
                    onChange={e => setComboFacturaNum(e.target.value)}
                    placeholder="ej. 001-002-1458"
                    className="h-9 rounded-xl text-xs bg-white border-slate-300"
                  />
                </div>
              </div>

              <div>
                <Label className="text-[11px] font-bold text-slate-700 block mb-1">
                  Lugar / Lubricadora
                </Label>
                <Input
                  value={comboTaller}
                  onChange={e => setComboTaller(e.target.value)}
                  placeholder="ej. Lubricadora Vilcabamba / San Pedro"
                  className="h-9 rounded-xl text-xs bg-white border-slate-300"
                />
              </div>
            </div>

            {/* Bifurcación de Pagador si hay un costo pactado en el Combo */}
            {(parseFloat(comboFacturaValor) || 0) > 0 && (
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 space-y-2.5 shrink-0 animate-in fade-in duration-150">
                {/* Alerta inteligente de Fecha Anterior */}
                {(() => {
                  const today = new Date().toISOString().split('T')[0];
                  const fechaServicio = comboModoRetroactivo ? (comboFechaServicio || today) : today;
                  const esFechaAnterior = fechaServicio < today;

                  if (esFechaAnterior && comboPagador === 'AYUDANTE') {
                    return (
                      <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-400/40 text-amber-900 text-xs flex items-start gap-2 animate-in fade-in duration-150">
                        <span className="text-base shrink-0">🛡️</span>
                        <div className="space-y-0.5">
                          <p className="font-black text-[11px] leading-tight text-amber-950">
                            Mantenimiento de fecha anterior ({fechaServicio})
                          </p>
                          <p className="text-[10px] text-amber-800 leading-tight">
                            Solo se registrarán los datos del mantenimiento porque esos valores ya los pagó el ayudante el día del mantenimiento. No se descontará en el arqueo de hoy ni se duplicará al socio.
                          </p>
                        </div>
                      </div>
                    );
                  }
                  return null;
                })()}

                <div className="flex items-center justify-between">
                  <Label className="text-[11px] font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                    <span>💳</span>
                    ¿Quién cubre este gasto de lubricadora? *
                  </Label>
                  <span className="text-[10px] font-black text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full">
                    ${(parseFloat(comboFacturaValor) || 0).toFixed(2)}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {/* Opción A: Descontar en caja del ayudante */}
                  {(() => {
                    const today = new Date().toISOString().split('T')[0];
                    const fechaServicio = comboModoRetroactivo ? (comboFechaServicio || today) : today;
                    const esFechaAnterior = fechaServicio < today;

                    return (
                      <button
                        type="button"
                        onClick={() => setComboPagador('AYUDANTE')}
                        className={
                          'p-2.5 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between min-h-[64px] ' +
                          (comboPagador === 'AYUDANTE'
                            ? 'bg-amber-500/15 border-amber-500 text-amber-950 font-black ring-1 ring-amber-500 shadow-xs'
                            : 'bg-white border-slate-200 text-slate-700 font-bold hover:bg-slate-100/60')
                        }
                      >
                        <div className="flex items-center gap-1.5 font-black text-xs mb-1">
                          <span>🚌</span>
                          <span>{esFechaAnterior ? 'Pagó Ayudante (Ruta)' : 'Descontar en caja ayudante'}</span>
                        </div>
                        <p className="text-[10px] text-slate-500 leading-tight">
                          {esFechaAnterior
                            ? 'Solo se registrarán los datos del mantenimiento porque esos valores ya los pagó el ayudante el día del mantenimiento.'
                            : 'Se liquida en caja hoy con el arqueo del viaje.'}
                        </p>
                      </button>
                    );
                  })()}

                  {/* Opción B: Paga Socio */}
                  <button
                    type="button"
                    onClick={() => setComboPagador('SOCIO')}
                    className={
                      'p-2.5 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between min-h-[64px] ' +
                      (comboPagador === 'SOCIO'
                        ? 'bg-purple-600/15 border-purple-600 text-purple-950 font-black ring-1 ring-purple-600 shadow-xs'
                        : 'bg-white border-slate-200 text-slate-700 font-bold hover:bg-slate-100/60')
                    }
                  >
                    <div className="flex items-center gap-1.5 font-black text-xs mb-1">
                      <span>👤</span>
                      <span>Paga el Socio</span>
                    </div>
                    <p className="text-[10px] text-slate-500 leading-tight">
                      Acordado por WhatsApp/llamada. Arqueo del ayudante queda en $0.
                    </p>
                  </button>
                </div>

                {/* Si PAGA EL SOCIO: 3 Botones de 1 toque */}
                {comboPagador === 'SOCIO' && (
                  <div className="bg-purple-50/70 border border-purple-200 rounded-2xl p-3 space-y-2 animate-in fade-in duration-150">
                    <Label className="text-[10px] font-black text-purple-950 uppercase tracking-wider block">
                      Modalidad acordada con el Socio:
                    </Label>

                    <div className="grid grid-cols-3 gap-1.5">
                      {/* Botón 1: Transfiere Todo */}
                      <button
                        type="button"
                        onClick={() => {
                          setComboSocioModalidad('TRANSFERENCIA_TOTAL');
                          setComboSocioAbono('');
                        }}
                        className={
                          'p-2 rounded-xl border text-center transition-all cursor-pointer flex flex-col items-center justify-center ' +
                          (comboSocioModalidad === 'TRANSFERENCIA_TOTAL'
                            ? 'bg-emerald-600 border-emerald-700 text-white font-black shadow-xs'
                            : 'bg-white border-slate-200 text-slate-700 font-bold hover:bg-slate-50')
                        }
                      >
                        <span className="text-[10px] uppercase block">Transfiere Todo</span>
                        <span className="text-xs font-black block mt-0.5">
                          {'$' + (parseFloat(comboFacturaValor) || 0).toFixed(2)}
                        </span>
                      </button>

                      {/* Botón 2: Transfiere una Parte */}
                      <button
                        type="button"
                        onClick={() => {
                          setComboSocioModalidad('TRANSFERENCIA_PARCIAL');
                          if (!comboSocioAbono) {
                            const total = parseFloat(comboFacturaValor) || 0;
                            setComboSocioAbono(total > 0 ? (Math.round((total / 2) * 100) / 100).toString() : '');
                          }
                        }}
                        className={
                          'p-2 rounded-xl border text-center transition-all cursor-pointer flex flex-col items-center justify-center ' +
                          (comboSocioModalidad === 'TRANSFERENCIA_PARCIAL'
                            ? 'bg-amber-500 border-amber-600 text-slate-950 font-black shadow-xs'
                            : 'bg-white border-slate-200 text-slate-700 font-bold hover:bg-slate-50')
                        }
                      >
                        <span className="text-[10px] uppercase block">Una Parte</span>
                        <span className="text-[11px] block mt-0.5">Anticipo + Saldo</span>
                      </button>

                      {/* Botón 3: Saca Fiado ($0 hoy) */}
                      <button
                        type="button"
                        onClick={() => {
                          setComboSocioModalidad('CREDITO_FIADO');
                          setComboSocioAbono('0');
                        }}
                        className={
                          'p-2 rounded-xl border text-center transition-all cursor-pointer flex flex-col items-center justify-center ' +
                          (comboSocioModalidad === 'CREDITO_FIADO'
                            ? 'bg-rose-600 border-rose-700 text-white font-black shadow-xs'
                            : 'bg-white border-slate-200 text-slate-700 font-bold hover:bg-slate-50')
                        }
                      >
                        <span className="text-[10px] uppercase block">Saca Fiado</span>
                        <span className="text-xs font-black block mt-0.5">$0 Hoy (Crédito)</span>
                      </button>
                    </div>

                    {/* Detalle si es pago parcial */}
                    {comboSocioModalidad === 'TRANSFERENCIA_PARCIAL' && (
                      <div className="pt-2 border-t border-purple-200 space-y-1.5">
                        <div className="flex items-center gap-2">
                          <Label className="text-[10px] font-bold text-purple-950 shrink-0">
                            Monto transferido por el socio hoy ($):
                          </Label>
                          <Input
                            type="number"
                            step="0.01"
                            value={comboSocioAbono}
                            onChange={e => setComboSocioAbono(e.target.value)}
                            placeholder="0.00"
                            className="h-8 rounded-lg text-xs bg-white border-purple-300 font-black text-amber-900"
                          />
                        </div>
                        {(() => {
                          const total = parseFloat(comboFacturaValor) || 0;
                          const abono = parseFloat(comboSocioAbono) || 0;
                          const saldo = Math.max(0, total - abono);
                          return (
                            <div className="flex items-center justify-between text-[11px] bg-white/90 p-2 rounded-xl border border-purple-200">
                              <span className="text-emerald-700 font-bold">Transferido: ${abono.toFixed(2)}</span>
                              <span className="text-amber-800 font-black">Saldo Deuda Taller: ${saldo.toFixed(2)}</span>
                            </div>
                          );
                        })()}
                      </div>
                    )}

                    {comboSocioModalidad === 'TRANSFERENCIA_TOTAL' && (
                      <p className="text-[10px] text-emerald-800 bg-emerald-100/80 p-1.5 rounded-lg text-center font-bold">
                        ✓ Transferencia completa por ${(parseFloat(comboFacturaValor) || 0).toFixed(2)}. Gasto liquidado.
                      </p>
                    )}

                    {comboSocioModalidad === 'CREDITO_FIADO' && (
                      <p className="text-[10px] text-rose-800 bg-rose-100/80 p-1.5 rounded-lg text-center font-bold">
                        ⚠️ Deuda completa por ${(parseFloat(comboFacturaValor) || 0).toFixed(2)} asentada a crédito pendiente.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Botones de acción final */}
            <div className="flex items-center gap-2 pt-1">
              <Button
                type="button"
                onClick={() => setIsComboModalOpen(false)}
                variant="ghost"
                className="flex-1 h-11 rounded-xl text-gray-600 font-bold text-xs"
              >
                Cancelar
              </Button>
              {(() => {
                const odoBus = parseInt(comboKm, 10) || kmActual;
                const odoServicio = parseInt(comboKmServicio, 10) || 0;
                const esInvalido = comboModoRetroactivo && (odoServicio > odoBus || odoServicio <= 0);
                const calculo = comboModoRetroactivo ? calcularDesgasteRegularizacion(odoBus, odoServicio, 5000) : null;

                return (
                  <Button
                    type="button"
                    disabled={esInvalido}
                    onClick={handleGuardarComboLubricadora}
                    className={
                      "flex-1 h-11 rounded-xl font-black text-xs shadow-md flex items-center justify-center gap-1.5 transition-all " +
                      (esInvalido
                        ? "bg-rose-300 text-rose-800 cursor-not-allowed"
                        : "bg-amber-500 hover:bg-amber-600 text-slate-950")
                    }
                  >
                    {esInvalido ? (
                      <>
                        <AlertTriangle className="w-4 h-4 text-rose-700" />
                        Km Mayor al Tablero (Bloqueado)
                      </>
                    ) : comboModoRetroactivo && calculo && !calculo.esInvalido ? (
                      <>
                        <Save className="w-4 h-4 fill-slate-950" />
                        Calibrar a {calculo.kmRestantes.toLocaleString()} km Restantes
                      </>
                    ) : (
                      <>
                        <Zap className="w-4 h-4 fill-slate-950" />
                        Asentar Servicio (1 Clic)
                      </>
                    )}
                  </Button>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* FASE A & 3: MODAL ERGONÓMICO DE HISTORIAL EN ZONA DEL PULGAR */}
      {/* ========================================================= */}
      {isHistorialModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white rounded-t-3xl sm:rounded-3xl border border-slate-200 w-full max-w-lg max-h-[90vh] flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-200">
            {/* Tirador táctil ergonómico para smartphones */}
            <div className="w-12 h-1.5 rounded-full bg-slate-300 mx-auto mt-2.5 sm:hidden shrink-0" />

            {/* Cabecera del Historial con Sincronización a BD */}
            <div className="p-3.5 sm:p-4 border-b border-slate-100 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-amber-500/15 text-amber-900 flex items-center justify-center shrink-0">
                  <History className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <h3 className="font-black text-sm text-slate-900">
                      Historial de Mantenimientos
                    </h3>
                    <Badge className="bg-amber-100 text-amber-900 border-amber-300 text-[10px] px-1.5 py-0 font-extrabold">
                      Bus {disco}
                    </Badge>
                  </div>
                  <p className="text-[11px] text-slate-500 font-medium truncate">
                    Control operativo y financiero del vehículo
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={ejecutarSincronizacionManual}
                  disabled={isSyncingManual}
                  className="h-8 px-2.5 rounded-full bg-amber-100/80 hover:bg-amber-200 text-amber-900 border border-amber-300 text-[11px] font-extrabold flex items-center gap-1.5 transition active:scale-95 cursor-pointer disabled:opacity-50 shadow-xs"
                  title="Sincronizar subida y bajada con la base de datos central"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-amber-800 ${isSyncingManual ? 'animate-spin text-amber-600' : ''}`} />
                  <span className="text-[11px]">{isSyncingManual ? 'Sincronizando...' : 'Sincronizar'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsHistorialModalOpen(false)}
                  className="w-8 h-8 rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200 flex items-center justify-center transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* FASE 3: TARJETA DE RESUMEN EJECUTIVO (ZONA DEL PULGAR) */}
            <div className="px-3.5 pt-3 pb-2 bg-gradient-to-r from-amber-500/10 via-slate-50 to-emerald-500/10 border-b border-slate-200/80 shrink-0">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="p-2 rounded-xl bg-white border border-slate-200 shadow-2xs text-center">
                  <span className="text-[10px] font-bold text-slate-500 block uppercase tracking-wider">Total Gastado</span>
                  <span className="text-xs sm:text-sm font-black text-slate-900 font-mono">
                    ${resumenHistorial.totalInvertido.toFixed(2)}
                  </span>
                  <span className="text-[9px] text-slate-400 block font-medium">
                    {resumenHistorial.totalServicios} servicios
                  </span>
                </div>

                <div className="p-2 rounded-xl bg-orange-50/80 border border-orange-200 shadow-2xs text-center">
                  <span className="text-[10px] font-bold text-orange-800 block uppercase tracking-wider">Chofer / Novedad</span>
                  <span className="text-xs sm:text-sm font-black text-orange-950 font-mono">
                    ${resumenHistorial.pagadoChofer.toFixed(2)}
                  </span>
                  <span className="text-[9px] text-orange-700 block font-medium">
                    {resumenHistorial.countChofer} arreglos
                  </span>
                </div>

                <div className="p-2 rounded-xl bg-blue-50/70 border border-blue-200 shadow-2xs text-center">
                  <span className="text-[10px] font-bold text-blue-700 block uppercase tracking-wider">En Ruta (Ayud.)</span>
                  <span className="text-xs sm:text-sm font-black text-blue-900 font-mono">
                    ${resumenHistorial.pagadoAyudante.toFixed(2)}
                  </span>
                  <span className="text-[9px] text-blue-600 block font-medium">
                    {resumenHistorial.countAyudante} paradas
                  </span>
                </div>

                <div className="p-2 rounded-xl bg-emerald-50/70 border border-emerald-200 shadow-2xs text-center">
                  <span className="text-[10px] font-bold text-emerald-700 block uppercase tracking-wider">Socio Propietario</span>
                  <span className="text-xs sm:text-sm font-black text-emerald-900 font-mono">
                    ${resumenHistorial.pagadoSocio.toFixed(2)}
                  </span>
                  <span className="text-[9px] text-emerald-600 block font-medium">
                    {resumenHistorial.countSocio} servicios
                  </span>
                </div>
              </div>

              {/* FASE 3: SELECTOR DE PAGADOR RÁPIDO (1 TOQUE CON EL PULGAR) */}
              <div className="flex items-center gap-1.5 mt-2 bg-slate-200/60 p-1 rounded-xl">
                {[
                  { id: 'TODOS', label: 'Todos', count: resumenHistorial.totalServicios },
                  { id: 'CHOFER', label: '🔧 Chofer', count: resumenHistorial.countChofer },
                  { id: 'AYUDANTE', label: '🚌 Ruta (Ayud.)', count: resumenHistorial.countAyudante },
                  { id: 'SOCIO', label: '👤 Socio', count: resumenHistorial.countSocio },
                ].map(tab => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFiltroPagadorHistorial(tab.id as any)}
                    className={`flex-1 py-1 px-1.5 rounded-lg text-[10px] font-black transition-all flex items-center justify-center gap-1 cursor-pointer ${
                      filtroPagadorHistorial === tab.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span className="opacity-70 font-mono text-[9px]">({tab.count})</span>
                  </button>
                ))}
              </div>
            </div>

            {/* FASE 2: BARRA DE BÚSQUEDA Y FILTRADO OFFLINE (ZERO LATENCY) */}
            <div className="p-3 bg-slate-50 border-b border-slate-200/80 space-y-2 shrink-0">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  type="text"
                  value={busquedaHistorial}
                  onChange={e => setBusquedaHistorial(e.target.value)}
                  placeholder="Buscar por repuesto, aceite, taller, factura..."
                  className="pl-9 pr-8 h-9 text-xs bg-white rounded-xl border-slate-300 font-medium placeholder:text-slate-400"
                />
                {busquedaHistorial.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setBusquedaHistorial('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-slate-200 text-slate-600 hover:bg-slate-300 flex items-center justify-center text-xs cursor-pointer"
                  >
                    ✕
                  </button>
                )}
              </div>

              {/* Chips de Categorías / Estaciones de Taller */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar text-xs">
                {[
                  { id: 'TODAS', label: 'Todos', icon: '📋', count: historialParadas.length },
                  { id: 'ARREGLOS', label: 'Arreglos / Novedades', icon: '🔧' },
                  { id: 'LUBRICADORA', label: 'Aceite / Filtros', icon: '🛢️' },
                  { id: 'FRENOS', label: 'Frenos y Zapatas', icon: '🛑' },
                  { id: 'AIRE', label: 'Aire y Toberas', icon: '💨' },
                  { id: 'LLANTAS', label: 'Llantas / Alineación', icon: '🛞' },
                  { id: 'MAYOR', label: 'Taller Mayor', icon: '🛠️' },
                ].map(chip => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setFiltroEstacionHistorial(chip.id)}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-black shrink-0 transition-all flex items-center gap-1 cursor-pointer border ${
                      filtroEstacionHistorial === chip.id
                        ? 'bg-amber-500 text-slate-950 border-amber-500 shadow-2xs'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <span>{chip.icon}</span>
                    <span>{chip.label}</span>
                    {chip.count !== undefined && (
                      <span className="opacity-70 font-mono text-[9px]">({chip.count})</span>
                    )}
                  </button>
                ))}
              </div>

              {/* Indicador de resultados */}
              <div className="flex items-center justify-between text-[10px] text-slate-500 font-bold px-0.5 pt-0.5">
                <span>
                  Mostrando <strong className="text-slate-900">{paradasFiltradas.length}</strong> de {historialParadas.length} servicios
                </span>
                <span className="text-emerald-700 font-extrabold flex items-center gap-1">
                  <span>↓</span> Más reciente primero
                </span>
              </div>
            </div>

            {/* Lista Cronológica Scrollable */}
            <div className="p-3 sm:p-4 overflow-y-auto space-y-2.5 flex-1">
              {paradasFiltradas.length === 0 ? (
                <div className="text-center py-10 px-4 space-y-2">
                  <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 mx-auto flex items-center justify-center">
                    {historialParadas.length === 0 ? (
                      <History className="w-6 h-6" />
                    ) : (
                      <Search className="w-6 h-6" />
                    )}
                  </div>
                  <p className="text-xs font-bold text-slate-700">
                    {historialParadas.length === 0
                      ? 'Sin mantenimientos registrados aún'
                      : 'No se encontraron mantenimientos'}
                  </p>
                  <p className="text-[11px] text-slate-400 max-w-xs mx-auto">
                    {historialParadas.length === 0
                      ? 'Cuando asientes una parada de taller o lubricadora, aparecerá aquí cronológicamente con su odómetro y pagador.'
                      : `No hay resultados que coincidan con la búsqueda "${busquedaHistorial}" o filtro seleccionado.`}
                  </p>
                  {historialParadas.length > 0 && (busquedaHistorial || filtroEstacionHistorial !== 'TODAS' || filtroPagadorHistorial !== 'TODOS') && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setBusquedaHistorial('');
                        setFiltroEstacionHistorial('TODAS');
                        setFiltroPagadorHistorial('TODOS');
                      }}
                      className="h-8 text-xs font-bold rounded-xl mt-2 cursor-pointer"
                    >
                      Limpiar Filtros
                    </Button>
                  )}
                </div>
              ) : (
                paradasFiltradas.map((p, idx) => {
                  const esAyudante = p.pagador === 'AYUDANTE';
                  const odometroBase = p.odometroServicio && p.odometroServicio > 0 ? p.odometroServicio : (p.odometroKm || 0);
                  const kmRodados = p.kmRodadosDesdeServicio ?? (odometroBase > 0 ? Math.max(0, kmActual - odometroBase) : 0);

                  return (
                    <div
                      key={p.id || idx}
                      className="p-3 rounded-2xl border border-slate-200/90 bg-white hover:bg-slate-50/70 transition-all space-y-2 shadow-2xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-black text-xs text-slate-900 truncate">
                              {p.estacionNombre}
                            </span>
                            {(() => {
                              const clasif = determinarTipoMantenimientoExperto(p);
                              return (
                                <span className={`text-[9px] px-1.5 py-0.2 rounded-md border flex items-center gap-1 ${clasif.badgeClass}`}>
                                  <span>{clasif.icono}</span>
                                  <span>{clasif.tipo}</span>
                                </span>
                              );
                            })()}
                            <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-mono border border-slate-200">
                              {odometroBase.toLocaleString()} km
                            </span>
                            {kmRodados > 0 ? (
                              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-amber-100/80 text-amber-900 border border-amber-200 font-mono">
                                Hace {kmRodados.toLocaleString()} km
                              </span>
                            ) : (
                              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-emerald-100 text-emerald-800 border border-emerald-200">
                                En este odómetro
                              </span>
                            )}
                            {p.esRetroactivo && (
                              <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300">
                                ⏱️ Regularizado
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-600 flex-wrap">
                            <span className="flex items-center gap-1 font-medium">
                              <Building2 className="w-3 h-3 text-slate-400 shrink-0" />
                              <strong className="text-slate-800">{p.taller || 'Taller sin nombre'}</strong>
                            </span>
                            {p.factura && (
                              <span className="font-mono text-slate-600 bg-slate-50 px-1.5 py-0.5 rounded-md border border-slate-200 text-[10px]">
                                Fac: {p.factura}
                              </span>
                            )}
                          </div>

                          {/* Detalle preciso del trabajo realizado o repuestos cambiados */}
                          {p.detalleTrabajo && (
                            <div className="mt-1 p-2 rounded-xl bg-slate-50 border border-slate-200/90 text-[11px] text-slate-800 leading-snug">
                              <span className="font-extrabold text-slate-900 block text-[10px] uppercase tracking-wider text-slate-500 mb-0.5">
                                🔧 Trabajo / Repuestos:
                              </span>
                              <span className="font-semibold text-slate-800">
                                {p.detalleTrabajo}
                              </span>
                            </div>
                          )}

                          {/* Chips o repuestos asociados si existen */}
                          {p.itemsRealizados && p.itemsRealizados.length > 0 && !p.detalleTrabajo && (
                            <div className="flex items-center gap-1 flex-wrap mt-1.5">
                              {p.itemsRealizados.slice(0, 6).map((nombreItem, i) => (
                                <span
                                  key={i}
                                  className="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200 flex items-center gap-0.5"
                                >
                                  <span>✓</span> {nombreItem}
                                </span>
                              ))}
                              {p.itemsRealizados.length > 6 && (
                                <span className="text-[9px] text-slate-400 font-bold">
                                  +{p.itemsRealizados.length - 6} más
                                </span>
                              )}
                            </div>
                          )}

                          {/* Fallback para códigos de catálogo si no tiene detalleTrabajo ni itemsRealizados */}
                          {!p.detalleTrabajo && (!p.itemsRealizados || p.itemsRealizados.length === 0) && p.codigosMantenimiento && p.codigosMantenimiento.length > 0 && (
                            <div className="flex items-center gap-1 flex-wrap mt-1.5">
                              {p.codigosMantenimiento.slice(0, 5).map((cod) => {
                                const matchedItem = items.find(it => it.codigo === cod);
                                const nombreCorto = matchedItem?.nombre || cod.replace('MNT-', '');
                                return (
                                  <span
                                    key={cod}
                                    className="text-[9px] font-bold px-1.5 py-0.2 rounded-md bg-slate-100 text-slate-600 border border-slate-200"
                                  >
                                    ✓ {nombreCorto}
                                  </span>
                                );
                              })}
                              {p.codigosMantenimiento.length > 5 && (
                                <span className="text-[9px] text-slate-400 font-bold">
                                  +{p.codigosMantenimiento.length - 5} más
                                </span>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Costo total */}
                        <div className="text-right shrink-0">
                          <span className="text-sm font-black text-slate-900 block font-mono">
                            ${(p.costoTotal || 0).toFixed(2)}
                          </span>
                          <span className="text-[9px] font-bold text-slate-400 block">
                            {p.fecha}
                          </span>
                        </div>
                      </div>

                      {/* Barra de Modalidad / Quién pagó */}
                      <div className="pt-1.5 border-t border-slate-100 flex items-center justify-between gap-2 flex-wrap">
                        {p.pagador === 'CHOFER' || p.costoTotal === 0 ? (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-orange-100 text-orange-950 border border-orange-200 flex items-center gap-1">
                            <span>🔧</span>
                            <span>Conductor (Mano de obra / Novedad en ruta)</span>
                          </span>
                        ) : esAyudante ? (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-blue-100 text-blue-900 border border-blue-200 flex items-center gap-1">
                            <span>🚌</span>
                            <span>Cubierto en Ruta por Ayudante</span>
                            {p.descontadoEnVT && (
                              <span className="text-[9px] text-blue-700 font-semibold">• Descontado en VT</span>
                            )}
                          </span>
                        ) : p.socioModalidad === 'TRANSFERENCIA_TOTAL' ? (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-900 border border-emerald-200 flex items-center gap-1">
                            <span>👤</span>
                            <span>Pagado por Socio (Transferencia 100%)</span>
                          </span>
                        ) : p.socioModalidad === 'TRANSFERENCIA_PARCIAL' ? (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-amber-100 text-amber-900 border border-amber-200 flex items-center gap-1">
                            <span>👤</span>
                            <span>Socio: Anticipo ${(p.socioMontoTransferido || 0).toFixed(2)} • Saldo: ${(p.socioSaldoPendiente || 0).toFixed(2)}</span>
                          </span>
                        ) : (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-rose-100 text-rose-900 border border-rose-200 flex items-center gap-1">
                            <span>👤</span>
                            <span>Socio: Crédito Fiado • Deuda: ${(p.socioSaldoPendiente || p.costoTotal || 0).toFixed(2)}</span>
                          </span>
                        )}

                        <span className="text-[9px] text-slate-400 font-medium">
                          {p.createdAt ? new Date(p.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* FASE 3: Pie del Modal con botón táctil ergonómico de 48px para el pulgar */}
            <div className="p-3 border-t border-slate-200/80 bg-slate-50/80 rounded-b-3xl shrink-0">
              <Button
                type="button"
                onClick={() => setIsHistorialModalOpen(false)}
                className="w-full h-12 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-black text-xs cursor-pointer shadow-md active:scale-[0.99] transition-transform"
              >
                Cerrar Historial
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL BOTTOM-SHEET: NOVEDAD O ARREGLO RÁPIDO FUERA DE CATÁLOGO (v3.60.12)  */}
      {/* ========================================================================= */}
      {isArregloModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200">
          <div className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col max-h-[92vh] overflow-hidden border border-slate-200 animate-in slide-in-from-bottom duration-300">
            {/* Cabecera Ergonómica */}
            <div className="p-4 bg-gradient-to-r from-orange-600 via-amber-600 to-amber-700 text-white flex items-center justify-between shrink-0 shadow-md">
              <div className="flex items-center gap-2.5">
                <span className="p-2 rounded-2xl bg-white/20 text-white text-xl flex items-center justify-center shadow-inner">
                  🔧
                </span>
                <div>
                  <h3 className="text-base font-black leading-tight flex items-center gap-1.5">
                    <span>Arreglo Rápido / Novedad</span>
                    <Badge className="bg-white/20 text-white text-[10px] font-black border-white/20">
                      Extraordinario
                    </Badge>
                  </h3>
                  <p className="text-xs text-orange-100 font-medium">
                    Bus {disco} • Trabajos fuera de catálogo oficial
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsArregloModalOpen(false)}
                className="p-2 rounded-full hover:bg-white/20 active:scale-95 text-white/80 hover:text-white transition-all cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Contenido con scroll táctil */}
            <div className="p-4 overflow-y-auto space-y-3.5 flex-1 text-slate-800">
              {/* Descripción del Trabajo */}
              <div>
                <label className="block text-xs font-black text-slate-700 uppercase tracking-wider mb-1 flex items-center gap-1">
                  <span>📝 Trabajo Realizado o Repuesto</span>
                  <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={arregloDescripcion}
                  onChange={(e) => setArregloDescripcion(e.target.value)}
                  placeholder="Ej: Enlainar paquete delantero derecho, soldadura escape, etc."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-orange-500 shadow-2xs placeholder:text-slate-400 placeholder:font-normal"
                />

                {/* Chips de sugerencias rápidas en 1 toque */}
                <div className="flex items-center gap-1.5 flex-wrap mt-2">
                  <span className="text-[10px] font-bold text-slate-400">Sugerencias:</span>
                  {[
                    'Enlainar paquete delantero',
                    'Parchada de llanta',
                    'Soldadura de escape',
                    'Ajuste de terminales',
                    'Cambio de fusible/foco',
                    'Engrase cruceta'
                  ].map((sug) => (
                    <button
                      key={sug}
                      type="button"
                      onClick={() => setArregloDescripcion(sug)}
                      className="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-orange-50 hover:bg-orange-100 text-orange-900 border border-orange-200 transition-colors cursor-pointer"
                    >
                      + {sug}
                    </button>
                  ))}
                </div>

                <p className="text-[10px] text-slate-500 mt-1 font-medium">
                  Escribe claro qué se hizo o qué repuesto se instaló para que el socio lo identifique.
                </p>
              </div>

              {/* Durabilidad y Alerta de Garantía Inteligente */}
              {arregloDurabilidadInfo && arregloDurabilidadInfo.duracionKm !== undefined && (
                <div className={`p-2.5 rounded-xl border text-xs flex items-start gap-2 ${
                  arregloDurabilidadInfo.alertaGarantia
                    ? 'bg-rose-50 border-rose-300 text-rose-900'
                    : 'bg-emerald-50 border-emerald-300 text-emerald-950'
                }`}>
                  <span className="text-base shrink-0">{arregloDurabilidadInfo.alertaGarantia ? '⚠️' : '📊'}</span>
                  <div className="space-y-0.5 flex-1">
                    <p className="font-black text-[11px] leading-tight">
                      {arregloDurabilidadInfo.alertaGarantia ? 'Alerta de Garantía / Reincidencia Prematura' : 'Durabilidad Histórica'}
                    </p>
                    <p className="text-[10px] leading-tight font-medium">
                      {arregloDurabilidadInfo.mensajeEvaluacion}
                      {arregloDurabilidadInfo.ultimoServicio && (
                        <span className="block mt-0.5 text-slate-600">
                          Último servicio: {arregloDurabilidadInfo.ultimoServicio.fecha} a {arregloDurabilidadInfo.ultimoServicio.odometroServicio?.toLocaleString()} km ({arregloDurabilidadInfo.ultimoServicio.detalleTrabajo || arregloDurabilidadInfo.ultimoServicio.taller || 'Taller'})
                        </span>
                      )}
                    </p>
                  </div>
                </div>
              )}

              {/* Grid Tacómetro, Costo y Fecha */}
              <div className="grid grid-cols-2 gap-3">
                {/* Odómetro con blindaje del ayudante */}
                <div>
                  <label className="block text-[11px] font-black text-slate-700 uppercase tracking-wider mb-1">
                    Tacómetro (Km)
                  </label>
                  <input
                    type="number"
                    value={arregloKm}
                    onChange={(e) => setArregloKm(e.target.value)}
                    placeholder={kmActual.toString()}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-black font-mono text-slate-900 focus:ring-2 focus:ring-orange-500 shadow-2xs"
                  />
                  <div className="mt-0.5 space-y-0.5">
                    <span className="text-[10px] text-slate-400 font-semibold block">
                      Actual bus: {kmActual.toLocaleString()} km
                    </span>
                    {arregloAyudanteKmRef && (
                      <div className="flex items-center justify-between text-[9px] bg-blue-50 border border-blue-200 text-blue-900 rounded-md px-1.5 py-0.5">
                        <span className="truncate">📋 Ayudante: <strong>{parseInt(arregloAyudanteKmRef.kmFinal, 10).toLocaleString()} km</strong></span>
                        <button
                          type="button"
                          onClick={() => setArregloKm(arregloAyudanteKmRef.kmFinal)}
                          className="text-[9px] font-black text-blue-700 underline cursor-pointer shrink-0 ml-1"
                        >
                          Usar
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Costo Factura (Único valor total requerido, sin fricción por pieza) */}
                <div>
                  <label className="block text-[11px] font-black text-slate-700 uppercase tracking-wider mb-1">
                    Costo Total ($) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={arregloCosto}
                    onChange={(e) => setArregloCosto(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-black font-mono text-slate-900 focus:ring-2 focus:ring-orange-500 shadow-2xs"
                  />
                  <span className="text-[10px] text-slate-400 font-semibold block mt-0.5">
                    $0 si fue garantía o cortesía
                  </span>
                </div>
              </div>

              {/* Repuestos / Piezas Instaladas (Opcional, 1 toque con una sola mano) */}
              <div className="p-3 bg-slate-50/80 border border-slate-200 rounded-2xl space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                    <span>⚙️ Repuestos / Piezas Instaladas</span>
                    <span className="text-[10px] font-normal text-slate-500 normal-case">(opcional)</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleAddPiezaArreglo}
                    className="flex items-center gap-1 text-[11px] font-bold text-orange-700 bg-orange-100 hover:bg-orange-200 px-2.5 py-1 rounded-xl transition cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Añadir Repuesto
                  </button>
                </div>

                {arregloPiezas.length === 0 ? (
                  <p className="text-[10px] text-slate-400 italic">
                    Si compraste repuestos específicos (kit selector, zapatas, empaques, etc.), añádelos aquí para registrar si fueron originales o alternativos y evaluar su calidad.
                  </p>
                ) : (
                  <div className="space-y-2 pt-1">
                    {arregloPiezas.map((pz, idx) => (
                      <div key={pz.id} className="p-2 bg-white rounded-xl border border-slate-200 shadow-2xs space-y-1.5">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-bold text-slate-400 w-4">{idx + 1}.</span>
                          <input
                            type="text"
                            value={pz.descripcion}
                            onChange={(e) => handleUpdatePiezaArreglo(pz.id, { descripcion: e.target.value })}
                            placeholder="Ej: Kit selector de marcha, zapatas, empaque..."
                            className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-900 placeholder:text-slate-400 placeholder:font-normal focus:ring-1 focus:ring-orange-500"
                          />
                          <button
                            type="button"
                            onClick={() => handleRemovePiezaArreglo(pz.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition cursor-pointer"
                            title="Eliminar repuesto"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        
                        {/* Toggle Original vs Alternativo en 1 toque + Marca libre */}
                        <div className="flex items-center gap-2 pl-5">
                          <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                            <button
                              type="button"
                              onClick={() => handleUpdatePiezaArreglo(pz.id, { esOriginal: true })}
                              className={`px-2 py-0.5 rounded-md text-[10px] font-black transition cursor-pointer ${
                                pz.esOriginal
                                  ? 'bg-emerald-600 text-white shadow-2xs'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              🛡️ Original
                            </button>
                            <button
                              type="button"
                              onClick={() => handleUpdatePiezaArreglo(pz.id, { esOriginal: false })}
                              className={`px-2 py-0.5 rounded-md text-[10px] font-black transition cursor-pointer ${
                                !pz.esOriginal
                                  ? 'bg-slate-700 text-white shadow-2xs'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              ⚙️ Alterno
                            </button>
                          </div>
                          <input
                            type="text"
                            value={pz.marca || ''}
                            onChange={(e) => handleUpdatePiezaArreglo(pz.id, { marca: e.target.value })}
                            placeholder="Marca opcional (ej: Hino, 555, Donaldson)"
                            className="flex-1 px-2 py-1 rounded-lg border border-slate-200 text-[10px] text-slate-800 placeholder:text-slate-400"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Impresiones / Diagnóstico del Trabajo */}
              <div>
                <label className="block text-[11px] font-black text-slate-700 uppercase tracking-wider mb-1">
                  💬 Impresiones / Diagnóstico del Trabajo (Opcional)
                </label>
                <textarea
                  rows={2}
                  value={arregloImpresiones}
                  onChange={(e) => setArregloImpresiones(e.target.value)}
                  placeholder="Ej: Se desgastó por falta de grasa; el empaque de escape estaba quemado y silbaba; etc."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-medium text-slate-900 focus:ring-2 focus:ring-orange-500 shadow-2xs resize-none placeholder:text-slate-400"
                />
              </div>

              {/* Fecha del Servicio con Auditoría */}
              <div>
                <label className="block text-[11px] font-black text-slate-700 uppercase tracking-wider mb-1">
                  Fecha del Arreglo / Servicio
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="date"
                    value={arregloFecha}
                    onChange={(e) => setArregloFecha(e.target.value)}
                    max={new Date().toISOString().split('T')[0]}
                    className="flex-1 px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-bold font-mono text-slate-900 focus:ring-2 focus:ring-orange-500 shadow-2xs"
                  />
                  {arregloFecha !== new Date().toISOString().split('T')[0] && (
                    <button
                      type="button"
                      onClick={() => setArregloFecha(new Date().toISOString().split('T')[0])}
                      className="px-2.5 py-2 text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl border border-slate-200 transition-colors"
                    >
                      Hoy
                    </button>
                  )}
                </div>
                {arregloFecha < new Date().toISOString().split('T')[0] && (
                  <p className="text-[10px] text-blue-700 font-semibold mt-1 bg-blue-50 border border-blue-200 rounded-lg px-2 py-1">
                    🛡️ <span className="font-bold">Fecha anterior:</span> Quedará registrado en el historial sin afectar la caja del ayudante en el arqueo de hoy.
                  </p>
                )}
              </div>

              {/* Taller, Factura y Mano de Obra */}
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10px] font-black text-slate-700 uppercase tracking-wider mb-1">
                    Taller / Mecánico
                  </label>
                  <input
                    type="text"
                    value={arregloTaller}
                    onChange={(e) => setArregloTaller(e.target.value)}
                    placeholder="Ej. Taller Pepe"
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-medium text-slate-900 focus:ring-2 focus:ring-orange-500 shadow-2xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-slate-700 uppercase tracking-wider mb-1">
                    Factura / Nota
                  </label>
                  <input
                    type="text"
                    value={arregloFactura}
                    onChange={(e) => setArregloFactura(e.target.value)}
                    placeholder="001-002"
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono text-slate-900 focus:ring-2 focus:ring-orange-500 shadow-2xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-slate-700 uppercase tracking-wider mb-1">
                    Mano Obra ($)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={arregloManoObra}
                    onChange={(e) => setArregloManoObra(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono font-bold text-slate-900 focus:ring-2 focus:ring-orange-500 shadow-2xs"
                  />
                </div>
              </div>

              {/* Quién asumió el pago */}
              <div className="pt-2 border-t border-slate-200 space-y-2">
                {/* Alerta inteligente de Fecha Anterior */}
                {(() => {
                  const today = new Date().toISOString().split('T')[0];
                  const esFechaAnterior = arregloFecha < today;

                  if (esFechaAnterior && arregloPagador === 'AYUDANTE') {
                    return (
                      <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-400/40 text-amber-900 text-xs flex items-start gap-2 animate-in fade-in duration-150">
                        <span className="text-base shrink-0">🛡️</span>
                        <div className="space-y-0.5">
                          <p className="font-black text-[11px] leading-tight text-amber-950">
                            Mantenimiento de fecha anterior ({arregloFecha})
                          </p>
                          <p className="text-[10px] text-amber-800 leading-tight">
                            Solo se registrarán los datos del mantenimiento porque esos valores ya los pagó el ayudante el día del mantenimiento. No se descontará en el arqueo de hoy ni se duplicará al socio.
                          </p>
                        </div>
                      </div>
                    );
                  }
                  return null;
                })()}

                <label className="block text-xs font-black text-slate-700 uppercase tracking-wider">
                  ¿Quién asume el valor?
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {/* Opción A: Descontar en caja del ayudante */}
                  {(() => {
                    const today = new Date().toISOString().split('T')[0];
                    const esFechaAnterior = arregloFecha < today;

                    return (
                      <button
                        type="button"
                        onClick={() => setArregloPagador('AYUDANTE')}
                        className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between min-h-[64px] ${
                          arregloPagador === 'AYUDANTE'
                            ? 'bg-blue-600/15 border-blue-600 text-blue-950 font-black ring-1 ring-blue-600 shadow-2xs'
                            : 'bg-slate-50 border-slate-200 text-slate-700 font-bold hover:bg-slate-100'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 mb-1">
                          <span className="font-black text-xs flex items-center gap-1">
                            <span>🚌</span> {esFechaAnterior ? 'Pagó Ayudante (Ruta)' : 'Descontar en caja ayudante'}
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-500 leading-tight">
                          {esFechaAnterior
                            ? 'Solo se registrarán los datos del mantenimiento porque esos valores ya los pagó el ayudante el día del mantenimiento.'
                            : 'Se liquida en caja hoy con el arqueo del viaje.'}
                        </p>
                      </button>
                    );
                  })()}

                  {/* Opción B: Socio Propietario */}
                  <button
                    type="button"
                    onClick={() => setArregloPagador('SOCIO')}
                    className={`py-2 px-3 rounded-xl border text-xs font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      arregloPagador === 'SOCIO'
                        ? 'bg-emerald-600 text-white border-emerald-700 shadow-xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <span>👤</span>
                    <span>Socio Propietario</span>
                  </button>
                </div>

                {/* Sub-modalidad del Socio */}
                {arregloPagador === 'SOCIO' && (
                  <div className="mt-2.5 p-3 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2">
                    <span className="text-[10px] font-black uppercase text-emerald-900 block">
                      Modalidad del Socio
                    </span>
                    <div className="grid grid-cols-3 gap-1.5 text-[10px] font-black">
                      <button
                        type="button"
                        onClick={() => setArregloSocioModalidad('TRANSFERENCIA_TOTAL')}
                        className={`py-1.5 px-1 rounded-lg border text-center transition-all cursor-pointer ${
                          arregloSocioModalidad === 'TRANSFERENCIA_TOTAL'
                            ? 'bg-emerald-700 text-white border-emerald-800'
                            : 'bg-white text-emerald-900 border-emerald-300'
                        }`}
                      >
                        100% Transferido
                      </button>
                      <button
                        type="button"
                        onClick={() => setArregloSocioModalidad('TRANSFERENCIA_PARCIAL')}
                        className={`py-1.5 px-1 rounded-lg border text-center transition-all cursor-pointer ${
                          arregloSocioModalidad === 'TRANSFERENCIA_PARCIAL'
                            ? 'bg-emerald-700 text-white border-emerald-800'
                            : 'bg-white text-emerald-900 border-emerald-300'
                        }`}
                      >
                        Anticipo
                      </button>
                      <button
                        type="button"
                        onClick={() => setArregloSocioModalidad('CREDITO_FIADO')}
                        className={`py-1.5 px-1 rounded-lg border text-center transition-all cursor-pointer ${
                          arregloSocioModalidad === 'CREDITO_FIADO'
                            ? 'bg-emerald-700 text-white border-emerald-800'
                            : 'bg-white text-emerald-900 border-emerald-300'
                        }`}
                      >
                        Crédito Fiado
                      </button>
                    </div>

                    {arregloSocioModalidad === 'TRANSFERENCIA_PARCIAL' && (
                      <div className="pt-1">
                        <label className="block text-[10px] font-bold text-emerald-900 mb-0.5">
                          Monto Transferido / Anticipo ($)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={arregloSocioAbono}
                          onChange={(e) => setArregloSocioAbono(e.target.value)}
                          placeholder="0.00"
                          className="w-full px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-white text-xs font-mono font-bold text-emerald-950"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Botones de acción en la zona del pulgar (Bottom Bar) */}
            <div className="p-3 bg-slate-50 border-t border-slate-200 flex items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsArregloModalOpen(false)}
                disabled={arregloIsSaving}
                className="h-12 px-4 rounded-2xl border-slate-300 text-slate-700 font-bold text-xs cursor-pointer"
              >
                Cancelar
              </Button>
              <Button
                type="button"
                onClick={handleGuardarArregloRapido}
                disabled={arregloIsSaving || !arregloDescripcion.trim()}
                className="h-12 flex-1 rounded-2xl bg-orange-600 hover:bg-orange-500 text-white font-black text-xs shadow-md active:scale-[0.99] transition-transform cursor-pointer disabled:opacity-50"
              >
                {arregloIsSaving ? (
                  <span className="flex items-center gap-2">
                    <RefreshCw className="w-4 h-4 animate-spin" /> Guardando...
                  </span>
                ) : (
                  <span className="flex items-center gap-1.5">
                    <span>💾</span> Guardar Arreglo en Historial
                  </span>
                )}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
