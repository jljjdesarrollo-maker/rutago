'use client';

import { useState, useRef } from 'react';
import {
  ArrowLeft,
  FileText,
  CalendarDays,
  Check,
  X,
  Loader2,
  Download,
  Camera,
  Image as ImageIcon,
  ZoomIn,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Trash2,
  Pencil,
  Plus,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { type SavedRecord } from './types';
import { healRecordOdometroQuincena } from '@/lib/odometro-calibracion-quincena';
import {
  recalculateTotalsForSobrante,
  sanitizeEditableExpenses,
  recalculateTotalsForExpenses,
} from '@/lib/canonical-record-payload';

interface RecordDetailProps {
  record: SavedRecord;
  onBack: () => void;
  isAdmin?: boolean;
  isSocio?: boolean;
  onRecordUpdated?: (updated: SavedRecord) => void;
}

export function RecordDetail({ record, onBack, isAdmin, isSocio, onRecordUpdated }: RecordDetailProps) {
  const showSocioAudit = Boolean(isSocio || isAdmin);
  const [editingDate, setEditingDate] = useState(false);
  const [newDate, setNewDate] = useState(record.date);
  const [savingDate, setSavingDate] = useState(false);
  const [liveRecord, setLiveRecord] = useState<SavedRecord>(() => healRecordOdometroQuincena(record).record);

  // Estados para edición de Sobrante / Faltante (exclusivo Socio / Admin)
  const [editingSobrante, setEditingSobrante] = useState(false);
  const [sobranteSign, setSobranteSign] = useState<'faltante' | 'sobrante'>('sobrante');
  const [sobranteAmount, setSobranteAmount] = useState('');
  const [savingSobrante, setSavingSobrante] = useState(false);
  const [sobranteMsg, setSobranteMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Estados para edición/eliminación de Gastos de Ruta (exclusivo Socio / Admin)
  const [editingExpenses, setEditingExpenses] = useState(false);
  const [draftExpenses, setDraftExpenses] = useState<Array<{ key: string; description: string; amount: string }>>([]);
  const [savingExpenses, setSavingExpenses] = useState(false);
  const [expensesMsg, setExpensesMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Estados para descarga, visor y reemplazo de foto
  const [showZoomModal, setShowZoomModal] = useState(false);
  const [showReplaceOptions, setShowReplaceOptions] = useState(false);
  const [pendingPhoto, setPendingPhoto] = useState<{ dataUrl: string; sizeKB: number } | null>(null);
  const [savingPhoto, setSavingPhoto] = useState(false);
  const [photoMsg, setPhotoMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const rec = healRecordOdometroQuincena(liveRecord).record;


  const formatDate = (dateStr: string) => {
    const [y, m, d] = dateStr.split('-');
    return `${d}/${m}/${y}`;
  };

  const handleSaveDate = async () => {
    if (newDate === rec.date) {
      setEditingDate(false);
      return;
    }
    setSavingDate(true);
    try {
      const res = await fetch('/api/records', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: rec.id, date: newDate }),
      });
      if (!res.ok) throw new Error('Error al actualizar');
      const updated = await res.json();
      setLiveRecord(updated);
      onRecordUpdated?.(updated);
      setEditingDate(false);
    } catch {
      setNewDate(rec.date);
      setEditingDate(false);
    } finally {
      setSavingDate(false);
    }
  };

  const handleCancelDate = () => {
    setNewDate(rec.date);
    setEditingDate(false);
  };

  const parsedSobranteAbs = (() => {
    const cleaned = sobranteAmount.replace(/,/g, '.').trim();
    if (!cleaned) return NaN;
    const n = Number(cleaned);
    return Number.isFinite(n) && n >= 0 ? n : NaN;
  })();

  const previewSobranteValue = Number.isFinite(parsedSobranteAbs)
    ? parsedSobranteAbs === 0
      ? 0
      : sobranteSign === 'faltante'
      ? -parsedSobranteAbs
      : parsedSobranteAbs
    : rec.sobrante;

  const tripsEfectivoRealTotal =
    rec.trips && rec.trips.length > 0
      ? rec.trips.reduce((s, t) => s + (Number(t.efectivoReal) || 0), 0)
      : null;

  const sobrantePreview = recalculateTotalsForSobrante({
    newSobrante: previewSobranteValue,
    currentSobrante: Number(rec.sobrante) || 0,
    currentProduction: Number(rec.production) || 0,
    currentEntregaAyudante: Number(rec.entregaAyudante) || 0,
    cajaComun: Number(rec.cajaComun) || 0,
    totalGastos: Number(rec.totalGastos) || 0,
    tickets: Number(rec.tickets) || 0,
    tripsEfectivoReal: tripsEfectivoRealTotal,
  });

  const handleOpenSobranteEditor = () => {
    const current = Number(rec.sobrante) || 0;
    setSobranteSign(current < 0 ? 'faltante' : 'sobrante');
    setSobranteAmount(Math.abs(current).toFixed(2));
    setSobranteMsg(null);
    setEditingSobrante(true);
  };

  const handleCancelSobrante = () => {
    setEditingSobrante(false);
    setSobranteMsg(null);
  };

  const handleSaveSobrante = async () => {
    if (!Number.isFinite(parsedSobranteAbs)) {
      setSobranteMsg({ type: 'error', text: 'Ingresa un monto válido (usa 0 para dejarlo en $0.00)' });
      return;
    }

    setSavingSobrante(true);
    setSobranteMsg(null);
    try {
      const discoMatch =
        String(rec.conductor || '').match(/BUS-(d{2})/i) ||
        String(rec.vtCode || '').match(/(d{2})/);
      const disco = discoMatch ? discoMatch[1] : '01';

      const res = await fetch('/api/records', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: rec.id,
          date: rec.date,
          conductor: rec.conductor,
          numeroDisco: disco,
          sobrante: previewSobranteValue,
          recalculateFromSobrante: true,
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || errData.message || `Error del servidor (${res.status})`);
      }

      const updated = await res.json();
      const merged = { ...rec, ...updated };
      setLiveRecord(merged);
      onRecordUpdated?.(merged);

      try {
        const localKey = `rg_record_${rec.date}_${disco}`;
        const existingLocal = localStorage.getItem(localKey);
        if (existingLocal) {
          localStorage.setItem(localKey, JSON.stringify(merged));
        }
      } catch {}

      setEditingSobrante(false);
      setSobranteMsg({ type: 'success', text: '✓ Sobrante / Faltante actualizado y totales recalculados' });
      setTimeout(() => setSobranteMsg(null), 4000);
    } catch (err: any) {
      console.error('Error guardando sobrante:', err);
      setSobranteMsg({ type: 'error', text: err.message || 'Error al guardar el sobrante/faltante' });
    } finally {
      setSavingSobrante(false);
    }
  };

  const expensesValidation = sanitizeEditableExpenses(
    draftExpenses.map((d) => ({ description: d.description, amount: d.amount }))
  );

  const expensesPreview = expensesValidation.valid
    ? recalculateTotalsForExpenses({
        expenses: expensesValidation.expenses,
        currentTotalGastos: Number(rec.totalGastos) || 0,
        currentProduction: Number(rec.production) || 0,
        currentEntregaAyudante: Number(rec.entregaAyudante) || 0,
        cajaComun: Number(rec.cajaComun) || 0,
        sobrante: Number(rec.sobrante) || 0,
        tickets: Number(rec.tickets) || 0,
        tripsEfectivoReal: tripsEfectivoRealTotal,
      })
    : null;

  const handleOpenExpensesEditor = () => {
    setDraftExpenses(
      (rec.expenses || []).map((e, idx) => ({
        key: e.id || `exp-${idx}-${Date.now()}`,
        description: e.description || '',
        amount: Number(e.amount || 0).toFixed(2),
      }))
    );
    setExpensesMsg(null);
    setEditingExpenses(true);
  };

  const handleCancelExpenses = () => {
    setEditingExpenses(false);
    setExpensesMsg(null);
  };

  const handleAddDraftExpense = () => {
    setDraftExpenses((prev) => [
      ...prev,
      {
        key: `new-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        description: '',
        amount: '',
      },
    ]);
    setExpensesMsg(null);
  };

  const handleUpdateDraftExpense = (
    key: string,
    field: 'description' | 'amount',
    value: string
  ) => {
    setDraftExpenses((prev) =>
      prev.map((item) => (item.key === key ? { ...item, [field]: value } : item))
    );
    setExpensesMsg(null);
  };

  const handleRemoveDraftExpense = (key: string) => {
    setDraftExpenses((prev) => prev.filter((item) => item.key !== key));
    setExpensesMsg(null);
  };

  const handleSaveExpenses = async () => {
    if (!expensesValidation.valid) {
      setExpensesMsg({
        type: 'error',
        text: expensesValidation.error || 'Verifica las descripciones y montos de los gastos',
      });
      return;
    }
    setSavingExpenses(true);
    setExpensesMsg(null);
    try {
      const discoMatch =
        String(rec.conductor || '').match(/BUS-(\d{2})/i) ||
        String(rec.vtCode || '').match(/(\d{2})/);
      const disco = discoMatch ? discoMatch[1] : null;

      const res = await fetch('/api/records', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: rec.id,
          date: rec.date,
          conductor: rec.conductor,
          ...(disco ? { numeroDisco: disco } : {}),
          expenses: expensesValidation.expenses,
          recalculateFromExpenses: true,
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || errData.message || `Error del servidor (${res.status})`);
      }

      const updated = await res.json();
      const merged = { ...rec, ...updated };
      setLiveRecord(merged);
      onRecordUpdated?.(merged);

      if (disco) {
        try {
          const localKey = `rg_record_${rec.date}_${disco}`;
          const existingLocal = localStorage.getItem(localKey);
          if (existingLocal) {
            localStorage.setItem(localKey, JSON.stringify(merged));
          }
        } catch {}
      }

      setEditingExpenses(false);
      setExpensesMsg({
        type: 'success',
        text: '✓ Gastos actualizados y Entrega Ayudante recalculada',
      });
      setTimeout(() => setExpensesMsg(null), 4000);
    } catch (err: unknown) {
      console.error('Error guardando gastos:', err);
      setExpensesMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Error al actualizar los gastos',
      });
    } finally {
      setSavingExpenses(false);
    }
  };

  // Procesamiento y compresión en cliente (HTML5 Canvas: max 960px, JPEG 72% para peso < 100 KB)
  const processImageFile = (file: File) => {
    if (!file || !file.type.startsWith('image/')) {
      setPhotoMsg({ type: 'error', text: 'El archivo seleccionado no es una imagen válida' });
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 960;
        let width = img.width;
        let height = img.height;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, width, height);
          const compressedBase64 = canvas.toDataURL('image/jpeg', 0.72);
          setPendingPhoto({
            dataUrl: compressedBase64,
            sizeKB: Math.round(compressedBase64.length / 1024),
          });
          setShowReplaceOptions(false);
          setPhotoMsg(null);
        }
      };
      img.src = e.target?.result as string;
    };
    reader.readAsDataURL(file);
  };

  // Descarga nativa de la imagen (móvil y escritorio)
  const handleDownloadPhoto = () => {
    if (!rec.photoUrl) return;
    const discoMatch =
      String(rec.conductor || '').match(/BUS-(\d{2})/i) ||
      String(rec.vtCode || '').match(/(\d{2})/);
    const disco = discoMatch ? discoMatch[1] : '01';
    const fileName = `Cuaderno_BUS-${disco}_${rec.date}.jpg`;

    if (rec.photoUrl.startsWith('data:')) {
      const link = document.createElement('a');
      link.href = rec.photoUrl;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } else {
      fetch(rec.photoUrl)
        .then((res) => res.blob())
        .then((blob) => {
          const blobUrl = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = blobUrl;
          link.download = fileName;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          URL.revokeObjectURL(blobUrl);
        })
        .catch((err) => {
          console.error('Error al descargar:', err);
          window.open(rec.photoUrl!, '_blank');
        });
    }
  };

  // Persistir nueva imagen en PostgreSQL con Doble Resolución (ID + Fecha/Disco) y Respaldo Offline
  const handleSaveNewPhoto = async () => {
    if (!pendingPhoto) return;
    setSavingPhoto(true);
    setPhotoMsg(null);
    try {
      const discoMatch =
        String(rec.conductor || '').match(/BUS-(\d{2})/i) ||
        String(rec.vtCode || '').match(/(\d{2})/);
      const disco = discoMatch ? discoMatch[1] : '01';

      const res = await fetch('/api/records', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: rec.id,
          date: rec.date,
          conductor: rec.conductor,
          numeroDisco: disco,
          photoUrl: pendingPhoto.dataUrl,
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || errData.message || `Error del servidor (${res.status})`);
      }

      const updated = await res.json();
      const merged = { ...rec, ...updated, photoUrl: pendingPhoto.dataUrl };
      setLiveRecord(merged);
      onRecordUpdated?.(merged);

      // Respaldo simultáneo en almacenamiento local (Offline-First)
      try {
        const localKey = `rg_record_${rec.date}_${disco}`;
        localStorage.setItem(localKey, JSON.stringify(merged));
      } catch {}

      setPendingPhoto(null);
      setPhotoMsg({ type: 'success', text: '✓ Foto del cuaderno actualizada y guardada correctamente' });
      setTimeout(() => setPhotoMsg(null), 3500);
    } catch (err: any) {
      console.error('Error guardando foto:', err);
      setPhotoMsg({ type: 'error', text: err.message || 'Error al guardar la foto' });
    } finally {
      setSavingPhoto(false);
    }
  };

  // Eliminar foto actual
  const handleDeletePhoto = async () => {
    if (!window.confirm('¿Seguro que deseas eliminar la foto de este cuaderno?')) return;
    setSavingPhoto(true);
    try {
      const discoMatch =
        String(rec.conductor || '').match(/BUS-(\d{2})/i) ||
        String(rec.vtCode || '').match(/(\d{2})/);
      const disco = discoMatch ? discoMatch[1] : '01';

      const res = await fetch('/api/records', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: rec.id,
          date: rec.date,
          conductor: rec.conductor,
          numeroDisco: disco,
          photoUrl: null,
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || errData.message || `Error del servidor (${res.status})`);
      }

      const updated = await res.json();
      const merged = { ...rec, ...updated, photoUrl: null };
      setLiveRecord(merged);
      onRecordUpdated?.(merged);

      try {
        const localKey = `rg_record_${rec.date}_${disco}`;
        localStorage.setItem(localKey, JSON.stringify(merged));
      } catch {}

      setPhotoMsg({ type: 'success', text: 'Foto eliminada del registro' });
      setTimeout(() => setPhotoMsg(null), 3500);
    } catch (err: any) {
      setPhotoMsg({ type: 'error', text: err.message || 'Error al eliminar foto' });
    } finally {
      setSavingPhoto(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F5F5]">
      {/* Inputs ocultos para Cámara directa y Galería/Archivos */}
      <input
        type="file"
        accept="image/*"
        capture="environment"
        ref={cameraInputRef}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) processImageFile(file);
          e.target.value = '';
        }}
        className="hidden"
      />
      <input
        type="file"
        accept="image/*"
        ref={fileInputRef}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) processImageFile(file);
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* Header */}
      <header className="sticky top-0 z-10 bg-white border-b border-[#D6D6D6] px-4 py-3 flex items-center justify-between shadow-xs">
        <button
          onClick={onBack}
          className="flex items-center gap-2 text-[#3A3A3A] font-semibold text-sm active:scale-95 transition cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5 text-[#912D26]" /> Volver
        </button>
        <span className="text-xs font-bold text-gray-500 uppercase tracking-wide">
          Detalle del Registro
        </span>
      </header>

      <main className="max-w-md mx-auto p-4 space-y-4 pb-12">
        {/* Banner de fecha y metadatos */}
        <div className="bg-white border border-[#D6D6D6] rounded-2xl p-4 shadow-xs">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2 text-sm font-bold text-[#3A3A3A]">
              <CalendarDays className="w-4 h-4 text-[#912D26]" />
              {editingDate ? (
                <div className="flex items-center gap-1.5">
                  <input
                    type="date"
                    value={newDate}
                    onChange={(e) => setNewDate(e.target.value)}
                    className="border border-[#D6D6D6] rounded-lg px-2 py-1 text-xs font-semibold text-[#3A3A3A] focus:outline-none focus:ring-2 focus:ring-[#912D26]"
                  />
                  <button
                    onClick={handleSaveDate}
                    disabled={savingDate}
                    className="w-7 h-7 rounded-lg bg-[#912D26] text-white flex items-center justify-center cursor-pointer active:scale-95 transition"
                  >
                    {savingDate ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    onClick={handleCancelDate}
                    disabled={savingDate}
                    className="w-7 h-7 rounded-lg bg-gray-200 text-gray-700 flex items-center justify-center cursor-pointer active:scale-95 transition"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <span>{formatDate(rec.date)}</span>
                  {isAdmin && (
                    <button
                      onClick={() => setEditingDate(true)}
                      className="text-[11px] font-semibold text-[#912D26] hover:underline cursor-pointer"
                    >
                      (Editar)
                    </button>
                  )}
                </div>
              )}
            </div>
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700">
              {rec.conductor || 'Sin Conductor'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs text-slate-600 bg-slate-50 p-2.5 rounded-xl border border-slate-200/60">
            <div>
              <span className="text-gray-400 block text-[10px] uppercase font-bold">Ayudante</span>
              <span className="font-semibold text-slate-800">{rec.ayudanteNombre || 'No asignado'}</span>
            </div>
            <div>
              <span className="text-gray-400 block text-[10px] uppercase font-bold">Odómetro / Kilometraje</span>
              <span className="font-semibold text-slate-800">
                {rec.kmFinal ? (
                  <div>
                    <span className="text-slate-900 font-extrabold text-sm">
                      {parseInt(String(rec.kmFinal).replace(/[^0-9]/g, ""), 10).toLocaleString()} km
                    </span>
                    <span className="text-slate-500 font-medium text-[11px] block">
                      {rec.kmInicial ? `Salida: ${parseInt(String(rec.kmInicial).replace(/[^0-9]/g, ""), 10).toLocaleString()} km • ` : ""}
                      {rec.km ? `Recorrido: +${rec.km} km` : ""}
                    </span>
                  </div>
                ) : rec.km ? (
                  `${rec.km} km`
                ) : rec.kmInicial && rec.kmFinal ? (
                  `${rec.kmInicial} - ${rec.kmFinal}`
                ) : (
                  "—"
                )}
              </span>
            </div>
          </div>
        </div>

        {/* Tarjeta Ejecutiva Diagnóstico de Caja (Exclusiva para el Socio/Admin) */}
        {showSocioAudit && (() => {
          const trips = rec.trips || [];
          const vueltasFaltante = trips.filter(t => (t.efectivoReal - t.income) <= -0.01);
          const vueltasSobrante = trips.filter(t => (t.efectivoReal - t.income) >= 0.01);
          const diffTrips = trips.reduce((s, t) => s + (t.efectivoReal - t.income), 0);
          const netDiff = parseFloat((diffTrips + (rec.sobrante || 0)).toFixed(2));

          if (Math.abs(netDiff) < 0.01) {
            return (
              <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 shadow-2xs">
                <p className="text-sm font-extrabold text-emerald-900">
                  🟢 Caja de Ruta Cuadrada al 100%
                </p>
                <p className="text-xs text-emerald-700 mt-0.5">
                  {vueltasFaltante.length === 0 && vueltasSobrante.length === 0
                    ? '$0.00 de diferencia en todas las vueltas registradas de la jornada.'
                    : `Jornada cuadrada tras ajuste de cierre (${rec.sobrante >= 0 ? '+' : '-'}$${Math.abs(rec.sobrante || 0).toFixed(2)}).`}
                </p>
              </div>
            );
          }

          if (netDiff < 0) {
            return (
              <div className="rounded-2xl bg-red-50 border border-red-200 p-4 shadow-2xs">
                <p className="text-sm font-extrabold text-red-900">
                  🔴 Alerta de Auditoría: Faltante de -${Math.abs(netDiff).toFixed(2)} en la jornada
                </p>
                <p className="text-xs text-red-700 mt-0.5">
                  {vueltasFaltante.length > 0
                    ? `Se detectaron ${vueltasFaltante.length} vuelta(s) con faltante${vueltasSobrante.length > 0 ? ` y ${vueltasSobrante.length} con sobrante` : ''}.`
                    : `Faltante asentado en el cierre de planilla (-${Math.abs(rec.sobrante || 0).toFixed(2)}).`}
                </p>
              </div>
            );
          }

          return (
            <div className="rounded-2xl bg-blue-50 border border-blue-200 p-4 shadow-2xs">
              <p className="text-sm font-extrabold text-blue-900">
                🔵 Auditoría de Caja: Excedente de +${netDiff.toFixed(2)} a favor del bus
              </p>
              <p className="text-xs text-blue-700 mt-0.5">
                {vueltasSobrante.length > 0
                  ? `Registrado en ${vueltasSobrante.length} vuelta(s) con sobrante${vueltasFaltante.length > 0 ? ` y ${vueltasFaltante.length} con faltante` : ''}.`
                  : `Excedente registrado en cierre de jornada.`}
              </p>
            </div>
          );
        })()}

        {/* Frecuencias */}
        <Card className="rounded-2xl border border-[#D6D6D6] bg-white">
          <CardHeader className="pb-2 pt-4 px-4">
            <CardTitle className="text-base font-semibold text-[#3A3A3A]">
              Frecuencias ({rec.trips.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-4 space-y-2">
            <div className="flex items-center justify-between px-2 py-1 text-[10px] font-bold text-gray-400 uppercase">
              <div className="flex-1">Frecuencia</div>
              <div className="w-16 text-right">Sistema</div>
              <div className="w-16 text-right">Real</div>
              <div className="w-20 text-right">Dif.</div>
            </div>
            {(rec.trips || []).map((trip, i) => {
              const odd = (i + 1) % 2 !== 0;
              const diff = trip.efectivoReal - trip.income;
              const hasDiff = Math.abs(diff) >= 0.01;
              const highlightClass =
                showSocioAudit && hasDiff
                  ? diff < 0
                    ? 'bg-red-50/70 border-l-4 border-red-600 ring-1 ring-red-200'
                    : 'bg-blue-50/70 border-l-4 border-blue-600 ring-1 ring-blue-200'
                  : odd
                  ? 'bg-[#912D26]/5 border-l-4 border-[#912D26]'
                  : 'bg-[#3A3A3A]/5 border-l-4 border-[#3A3A3A]';

              return (
                <div
                  key={trip.id || i}
                  className={`flex items-center gap-3 p-2.5 rounded-xl ${highlightClass}`}
                >
                  <span
                    className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 ${
                      odd ? 'bg-[#912D26] text-white' : 'bg-[#3A3A3A] text-white'
                    }`}
                  >
                    {i + 1}
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-[#3A3A3A] truncate">
                      {trip.routeFrom} → {trip.routeTo}
                    </p>
                    <p className="text-xs text-[#3A3A3A]/40">{trip.time || 'Sin hora'}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-semibold text-[#3A3A3A]">${trip.income.toFixed(2)}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-bold text-green-700">${trip.efectivoReal.toFixed(2)}</p>
                  </div>
                  <div className="w-20 text-right shrink-0">
                    {hasDiff ? (
                      showSocioAudit ? (
                        <span
                          className={`inline-block text-[10px] font-extrabold px-1.5 py-0.5 rounded-md ${
                            diff > 0
                              ? 'bg-blue-100 text-blue-800 border border-blue-200'
                              : 'bg-red-100 text-red-800 border border-red-200'
                          }`}
                        >
                          {diff > 0 ? `ℹ️ +${diff.toFixed(2)}` : `⚠️ -${Math.abs(diff).toFixed(2)}`}
                        </span>
                      ) : (
                        <span className={`text-xs font-bold ${diff > 0 ? 'text-blue-600' : 'text-red-600'}`}>
                          {diff > 0 ? '+' : ''}
                          {diff.toFixed(2)}
                        </span>
                      )
                    ) : (
                      <span className="text-xs text-gray-400">—</span>
                    )}
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>

        {/* Gastos */}
        <Card className="rounded-2xl border border-[#D6D6D6] bg-white">
          <CardHeader className="pb-2 pt-4 px-4 flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-base font-semibold text-red-600">Gastos</CardTitle>
            {showSocioAudit && !editingExpenses && (
              <button
                type="button"
                onClick={handleOpenExpensesEditor}
                title="Editar o eliminar gastos"
                className="text-xs font-semibold text-red-600 hover:text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg px-2.5 py-1 flex items-center gap-1 cursor-pointer transition-colors"
              >
                <Pencil className="w-3 h-3" />
                Editar
              </button>
            )}
          </CardHeader>
          <CardContent className="px-4 pb-4 space-y-2">
            {!(showSocioAudit && editingExpenses) ? (
              <>
                {(rec.expenses || []).length === 0 ? (
                  <p className="text-xs text-[#3A3A3A]/50 py-1">Sin gastos registrados</p>
                ) : (
                  (rec.expenses || []).map((exp) => (
                    <div key={exp.id} className="flex justify-between text-sm py-1 gap-2">
                      <span className="text-[#3A3A3A]/70">{exp.description}</span>
                      <span className="font-medium text-[#3A3A3A] shrink-0">
                        ${exp.amount.toFixed(2)}
                      </span>
                    </div>
                  ))
                )}
                <Separator className="my-1 bg-[#D6D6D6]" />
                <div className="flex justify-between text-sm font-bold text-red-600">
                  <span>Total Gastos</span>
                  <span>${rec.totalGastos.toFixed(2)}</span>
                </div>
                {expensesMsg?.type === 'success' && (
                  <div className="mt-2 rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
                    <span>{expensesMsg.text}</span>
                  </div>
                )}
              </>
            ) : (
              <div className="space-y-2.5 pt-1">
                {draftExpenses.length === 0 ? (
                  <p className="text-xs text-[#3A3A3A]/60 bg-[#F7F7F7] rounded-xl px-3 py-2.5 border border-[#E5E5E5]">
                    Todos los gastos fueron removidos. Total Gastos quedará en $0.00.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {draftExpenses.map((item, idx) => (
                      <div
                        key={item.key}
                        className="flex items-center gap-1.5 bg-[#F8F8F8] border border-[#E5E5E5] rounded-xl p-2"
                      >
                        <input
                          type="text"
                          value={item.description}
                          onChange={(e) =>
                            handleUpdateDraftExpense(item.key, 'description', e.target.value)
                          }
                          placeholder={`Descripción gasto ${idx + 1}`}
                          className="flex-1 min-w-0 bg-white border border-[#D6D6D6] rounded-lg px-2.5 py-1.5 text-xs text-[#3A3A3A] focus:outline-none focus:border-red-500"
                        />
                        <div className="flex items-center bg-white border border-[#D6D6D6] rounded-lg px-2 py-1.5 w-24 shrink-0 focus-within:border-red-500">
                          <span className="text-xs font-semibold text-[#3A3A3A]/50 mr-1">$</span>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            inputMode="decimal"
                            value={item.amount}
                            onChange={(e) =>
                              handleUpdateDraftExpense(item.key, 'amount', e.target.value)
                            }
                            placeholder="0.00"
                            className="w-full text-xs font-semibold text-[#3A3A3A] text-right focus:outline-none"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveDraftExpense(item.key)}
                          title="Eliminar gasto"
                          aria-label={`Eliminar gasto ${item.description || idx + 1}`}
                          className="p-1.5 rounded-lg text-red-600 hover:bg-red-100 transition-colors cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleAddDraftExpense}
                  className="w-full py-1.5 px-3 rounded-xl border border-dashed border-[#D6D6D6] text-xs font-semibold text-[#3A3A3A]/70 hover:text-[#3A3A3A] hover:border-[#912D26]/40 hover:bg-[#F8F8F8] flex items-center justify-center gap-1 cursor-pointer transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Agregar gasto
                </button>

                {expensesPreview && (
                  <div className="rounded-xl bg-red-50/70 border border-red-200 px-3 py-2 text-xs space-y-1">
                    <div className="flex justify-between text-[#3A3A3A]/80">
                      <span>Nuevo Total Gastos:</span>
                      <span className="font-bold text-red-700">
                        ${expensesPreview.totalGastos.toFixed(2)}
                      </span>
                    </div>
                    <div className="flex justify-between text-[#3A3A3A]/80">
                      <span>Nueva Entrega Ayudante:</span>
                      <span
                        className={`font-bold ${
                          expensesPreview.entregaAyudante >= 0
                            ? 'text-emerald-700'
                            : 'text-red-700'
                        }`}
                      >
                        ${expensesPreview.entregaAyudante.toFixed(2)}
                      </span>
                    </div>
                    <p className="text-[10px] text-[#3A3A3A]/50 pt-0.5">
                      Producción (${expensesPreview.production.toFixed(2)}) y Entrega Compañía ($
                      {expensesPreview.entregaCompania.toFixed(2)}) no cambian.
                    </p>
                  </div>
                )}

                {expensesMsg?.type === 'error' && (
                  <p className="text-xs text-red-600 font-semibold">{expensesMsg.text}</p>
                )}

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleCancelExpenses}
                    disabled={savingExpenses}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#F2F2F2] hover:bg-[#E5E5E5] text-[#3A3A3A] cursor-pointer flex items-center gap-1"
                  >
                    <X className="w-3.5 h-3.5" />
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveExpenses}
                    disabled={savingExpenses || !expensesValidation.valid}
                    className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-[#912D26] hover:bg-[#7A231D] text-white cursor-pointer flex items-center gap-1 disabled:opacity-60"
                  >
                    {savingExpenses ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Check className="w-3.5 h-3.5" />
                    )}
                    Guardar gastos
                  </button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Totals Sistema vs Real */}
        <Card className="rounded-2xl bg-[#912D26] text-white">
          <CardContent className="p-4 space-y-2">
            <p className="text-xs font-bold text-white/50 uppercase tracking-wide mb-1">
              Resumen por Frecuencias
            </p>
            <div className="flex justify-between text-sm">
              <span className="text-white/60">Total Sistema</span>
              <span className="font-semibold">
                S/ {rec.trips.reduce((s, t) => s + t.income, 0).toFixed(2)}
              </span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-white/60">Total Real (Contado)</span>
              <span className="font-bold text-[#4ADE80]">
                S/ {rec.trips.reduce((s, t) => s + t.efectivoReal, 0).toFixed(2)}
              </span>
            </div>
            {(() => {
              const dif =
                rec.trips.reduce((s, t) => s + t.efectivoReal, 0) -
                rec.trips.reduce((s, t) => s + t.income, 0);
              return Math.abs(dif) >= 0.01 ? (
                <div className="flex justify-between text-sm">
                  <span className="text-white/60">Diferencia</span>
                  <span className={`font-bold ${dif >= 0 ? 'text-blue-300' : 'text-red-300'}`}>
                    {dif >= 0 ? '+' : ''}
                    {dif.toFixed(2)}
                  </span>
                </div>
              ) : null;
            })()}
          </CardContent>
        </Card>

        {/* Summary Financiero */}
        <Card className="rounded-2xl bg-[#3A3A3A] text-white">
          <CardContent className="p-4 space-y-2">
            <div className="flex justify-between text-sm">
              <span className="text-white/60">Produccion (Real)</span>
              <span className="font-bold text-lg">S/ {rec.production.toFixed(2)}</span>
            </div>
            <p className="text-[10px] text-white/30">Efectivo contado + Sobrante/Faltante</p>
            <div className="space-y-2">
              <div className="flex items-center justify-between text-sm">
                <span className="text-white/60">Sobrante / Faltante</span>
                <div className="flex items-center gap-2">
                  <span
                    className={`font-semibold ${
                      rec.sobrante > 0
                        ? 'text-[#4ADE80]'
                        : rec.sobrante < 0
                        ? 'text-amber-400'
                        : 'text-white/70'
                    }`}
                  >
                    {rec.sobrante > 0 ? '+$' : rec.sobrante < 0 ? '-$' : '$'}
                    {Math.abs(rec.sobrante || 0).toFixed(2)}
                  </span>
                  {showSocioAudit && !editingSobrante && (
                    <button
                      type="button"
                      onClick={handleOpenSobranteEditor}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md bg-white/10 hover:bg-white/20 text-amber-300 transition-colors cursor-pointer"
                      title="Editar Sobrante / Faltante"
                    >
                      <Pencil className="w-3 h-3" />
                      Editar
                    </button>
                  )}
                </div>
              </div>

              {showSocioAudit && editingSobrante && (
                <div className="rounded-xl bg-white/10 border border-white/15 p-3 space-y-2.5">
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSobranteSign('faltante')}
                      className={`py-1.5 px-2 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                        sobranteSign === 'faltante'
                          ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                          : 'bg-black/20 border-white/10 text-white/60 hover:text-white'
                      }`}
                    >
                      Faltante (-)
                    </button>
                    <button
                      type="button"
                      onClick={() => setSobranteSign('sobrante')}
                      className={`py-1.5 px-2 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                        sobranteSign === 'sobrante'
                          ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                          : 'bg-black/20 border-white/10 text-white/60 hover:text-white'
                      }`}
                    >
                      Sobrante (+)
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className={`text-sm font-bold ${sobranteSign === 'faltante' ? 'text-amber-300' : 'text-emerald-300'}`}>
                      {sobranteSign === 'faltante' ? '-$' : '+$'}
                    </span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      inputMode="decimal"
                      value={sobranteAmount}
                      onChange={(e) => setSobranteAmount(e.target.value)}
                      placeholder="0.00"
                      className="flex-1 bg-black/30 border border-white/20 rounded-lg px-2.5 py-1.5 text-sm font-bold text-white focus:outline-none focus:border-amber-400"
                    />
                  </div>

                  {Number.isFinite(parsedSobranteAbs) && (
                    <div className="rounded-lg bg-black/25 px-2.5 py-2 text-[11px] space-y-1 border border-white/10">
                      <div className="flex justify-between text-white/75">
                        <span>Nueva Producción:</span>
                        <span className="font-bold text-white">S/ {sobrantePreview.production.toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between text-white/75">
                        <span>Nueva Entrega Ayudante:</span>
                        <span className={`font-bold ${sobrantePreview.entregaAyudante >= 0 ? 'text-[#4ADE80]' : 'text-red-400'}`}>
                          S/ {sobrantePreview.entregaAyudante.toFixed(2)}
                        </span>
                      </div>
                    </div>
                  )}

                  {sobranteMsg?.type === 'error' && (
                    <p className="text-[11px] text-rose-300 font-semibold">{sobranteMsg.text}</p>
                  )}

                  <div className="flex justify-end gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={handleCancelSobrante}
                      disabled={savingSobrante}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white/10 hover:bg-white/20 text-white/80 cursor-pointer flex items-center gap-1"
                    >
                      <X className="w-3.5 h-3.5" /> Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveSobrante}
                      disabled={savingSobrante}
                      className="px-3 py-1.5 rounded-lg text-xs font-bold bg-[#4ADE80] hover:bg-emerald-400 text-slate-950 cursor-pointer flex items-center gap-1 disabled:opacity-60"
                    >
                      {savingSobrante ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                      Guardar
                    </button>
                  </div>
                </div>
              )}

              {sobranteMsg?.type === 'success' && !editingSobrante && (
                <div className="rounded-lg bg-emerald-500/20 border border-emerald-400/40 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-200 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-[#4ADE80]" />
                  <span>{sobranteMsg.text}</span>
                </div>
              )}
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-white/60">Caja Comun</span>
              <span className="font-semibold">S/ {rec.cajaComun.toFixed(2)}</span>
            </div>
            <Separator className="bg-white/10" />
            <div className="flex justify-between text-sm">
              <span className="text-white/60">Total Gastos</span>
              <span className="font-semibold text-red-400">S/ {rec.totalGastos.toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-white/60">Tickets</span>
              <span className="font-semibold">S/ {rec.tickets.toFixed(2)}</span>
            </div>
            <Separator className="bg-white/10" />
            <div className="flex justify-between">
              <span className="text-sm text-white/80">Entrega Ayudante</span>
              <span
                className={`font-bold ${rec.entregaAyudante >= 0 ? 'text-[#4ADE80]' : 'text-red-400'}`}
              >
                S/ {rec.entregaAyudante.toFixed(2)}
              </span>
            </div>
            <p className="text-[10px] text-white/30">Produccion - Total Gastos</p>
            <div className="flex justify-between">
              <span className="text-sm text-white/80">Entrega Compania</span>
              <span
                className={`font-bold ${rec.entregaCompania >= 0 ? 'text-[#4ADE80]' : 'text-red-400'}`}
              >
                S/ {rec.entregaCompania.toFixed(2)}
              </span>
            </div>
            <p className="text-[10px] text-white/30">Caja Comun - Tickets</p>
          </CardContent>
        </Card>

        {/* FEEDBACK MENSAJES DE FOTO */}
        {photoMsg && (
          <div
            className={`p-3 rounded-xl text-xs font-semibold flex items-center gap-2 ${
              photoMsg.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                : 'bg-rose-50 text-rose-800 border border-rose-200'
            }`}
          >
            {photoMsg.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
            )}
            <span>{photoMsg.text}</span>
          </div>
        )}

        {/* MODAL / TARJETA DE CONFIRMACIÓN DE NUEVA FOTO */}
        {pendingPhoto && (
          <Card className="rounded-2xl border-2 border-amber-500 bg-amber-500/5 shadow-md">
            <CardContent className="p-4 space-y-3">
              <div className="flex items-center justify-between text-xs font-bold text-slate-800">
                <span className="flex items-center gap-1.5 text-amber-700">
                  <RefreshCw className="w-4 h-4" /> Nueva Foto Seleccionada
                </span>
                <span className="text-slate-500 font-mono text-[11px]">
                  {pendingPhoto.sizeKB} KB (optimizado)
                </span>
              </div>
              <div className="relative rounded-xl overflow-hidden border border-slate-300 bg-black/5">
                <img
                  src={pendingPhoto.dataUrl}
                  alt="Nueva Foto"
                  className="w-full h-48 object-contain bg-slate-900/10"
                />
              </div>
              <p className="text-[11px] text-slate-600">
                ¿Deseas guardar esta foto del cuaderno en la base de datos?
              </p>
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={savingPhoto}
                  onClick={() => setPendingPhoto(null)}
                  className="flex-1 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Cancelar
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={savingPhoto}
                  onClick={handleSaveNewPhoto}
                  className="flex-1 bg-[#912D26] hover:bg-[#7A241E] text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                >
                  {savingPhoto ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> Guardando...
                    </>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5" /> Guardar y Actualizar
                    </>
                  )}
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {/* SECCIÓN DE FOTO DEL CUADERNO */}
        {rec.photoUrl ? (
          <Card className="rounded-2xl border border-[#D6D6D6] bg-white shadow-xs">
            <CardContent className="p-4 space-y-3">
              {/* Header de la tarjeta con botones de acción */}
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <p className="text-sm font-bold text-[#3A3A3A] flex items-center gap-1.5">
                  <FileText className="w-4 h-4 text-[#912D26]" /> Foto del cuaderno
                </p>
                <div className="flex items-center gap-1.5">
                  {/* Botón Descargar */}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleDownloadPhoto}
                    className="h-8 px-2.5 rounded-xl text-xs font-semibold text-slate-700 hover:text-[#912D26] hover:bg-slate-50 border-slate-200 cursor-pointer active:scale-95 transition"
                    title="Descargar foto al teléfono o PC"
                  >
                    <Download className="w-3.5 h-3.5 mr-1 text-[#912D26]" />
                    Descargar
                  </Button>

                  {/* Botón Reemplazar Foto */}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setShowReplaceOptions(!showReplaceOptions)}
                    className="h-8 px-2.5 rounded-xl text-xs font-semibold text-slate-700 hover:text-amber-600 hover:bg-amber-50 border-slate-200 cursor-pointer active:scale-95 transition"
                    title="Reemplazar foto del cuaderno"
                  >
                    <RefreshCw className="w-3.5 h-3.5 mr-1 text-amber-500" />
                    Reemplazar
                  </Button>
                </div>
              </div>

              {/* Menú táctil para Reemplazar Foto (Cámara o Galería) */}
              {showReplaceOptions && (
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2 animate-in fade-in slide-in-from-top-1 duration-150">
                  <p className="text-[11px] font-semibold text-slate-600">
                    Selecciona el origen para la nueva foto:
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => cameraInputRef.current?.click()}
                      className="bg-[#912D26] hover:bg-[#7A241E] text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                    >
                      <Camera className="w-3.5 h-3.5" /> Abrir Cámara
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => fileInputRef.current?.click()}
                      className="rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <ImageIcon className="w-3.5 h-3.5 text-slate-600" /> Galería / PC
                    </Button>
                  </div>
                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      onClick={handleDeletePhoto}
                      className="text-[11px] text-rose-600 hover:text-rose-800 font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" /> Eliminar foto actual
                    </button>
                  </div>
                </div>
              )}

              {/* Imagen con toque para ampliar */}
              <div
                onClick={() => setShowZoomModal(true)}
                className="relative rounded-xl overflow-hidden border border-slate-200 bg-slate-900/5 group cursor-pointer"
                title="Toca para ver en pantalla completa"
              >
                <img
                  src={rec.photoUrl}
                  alt="Foto del cuaderno"
                  className="w-full h-56 object-contain bg-slate-950/5 group-hover:scale-[1.01] transition-transform duration-200"
                />
                <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 flex items-center justify-center transition-colors">
                  <span className="opacity-0 group-hover:opacity-100 bg-black/70 backdrop-blur-sm text-white px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 shadow-md transition-opacity">
                    <ZoomIn className="w-3.5 h-3.5" /> Ampliar pantalla completa
                  </span>
                </div>
              </div>
              <p className="text-[11px] text-slate-400 text-center">
                🔍 Toca la foto para ampliar a pantalla completa
              </p>
            </CardContent>
          </Card>
        ) : (
          /* Estado cuando el registro no tiene foto */
          <Card className="rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 shadow-xs">
            <CardContent className="p-6 text-center space-y-3">
              <FileText className="w-8 h-8 text-slate-400 mx-auto" />
              <div>
                <p className="text-sm font-bold text-slate-700">Sin foto del cuaderno</p>
                <p className="text-xs text-slate-400">
                  No se adjuntó una fotografía de la hoja física en este arqueo.
                </p>
              </div>
              <div className="flex justify-center gap-2 pt-1">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => cameraInputRef.current?.click()}
                  className="bg-[#912D26] hover:bg-[#7A241E] text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <Camera className="w-3.5 h-3.5" /> Tomar Foto
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => fileInputRef.current?.click()}
                  className="rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5 text-slate-600" /> Galería / PC
                </Button>
              </div>
            </CardContent>
          </Card>
        )}
      </main>

      {/* VISOR EN PANTALLA COMPLETA (ZOOM MODAL) */}
      {showZoomModal && rec.photoUrl && (
        <div className="fixed inset-0 z-50 bg-black/95 backdrop-blur-md flex flex-col animate-in fade-in duration-200">
          <div className="flex items-center justify-between p-4 border-b border-white/10 text-white">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-amber-400" />
              <span className="font-bold text-sm">
                Foto del Cuaderno • {formatDate(rec.date)}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleDownloadPhoto}
                className="bg-white/10 hover:bg-white/20 text-white border-white/20 rounded-xl text-xs font-bold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 mr-1" /> Descargar
              </Button>
              <button
                type="button"
                onClick={() => setShowZoomModal(false)}
                className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer active:scale-95 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-auto p-4 flex items-center justify-center">
            <img
              src={rec.photoUrl}
              alt="Foto del cuaderno ampliada"
              className="max-h-[85vh] max-w-full object-contain rounded-xl shadow-2xl"
            />
          </div>
          <div className="p-3 text-center text-xs text-slate-400 border-t border-white/10">
            Toca la X o presiona atrás para cerrar el visor
          </div>
        </div>
      )}
    </div>
  );
}
