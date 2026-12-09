import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import os from "os";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export interface EstadoMantenimientoItem {
  ultimoKm: number;
  fechaUltimo: string;
  tallerMecanico?: string;
  costoEstimado?: number;
  updatedAt?: string;
}

export interface BusMantenimientoConfig {
  busId: string;
  moduloActivo: boolean;
  nivelControl: "BASICO" | "MEDIO" | "TOTAL";
  itemsActivos?: Record<string, boolean>;
  intervalosPersonalizados?: Record<string, number>;
  combosPersonalizados?: Record<string, any>;
  catalogoPersonalizado?: any[];
  estadoItems?: Record<string, EstadoMantenimientoItem>;
  estadoSanitizedVersion?: number;
  decisionTomada: boolean;
  fechaDecision: string;
  origenDispositivo?: string;
  updatedAt: string;
}

function mergeEstadoItemsServer(
  prevMap: Record<string, EstadoMantenimientoItem> | undefined,
  incomingMap: Record<string, any> | undefined,
  forceOverwrite = false
): Record<string, EstadoMantenimientoItem> {
  const result: Record<string, EstadoMantenimientoItem> = { ...(prevMap || {}) };
  if (!incomingMap || typeof incomingMap !== "object") return result;

  for (const [codigo, rawVal] of Object.entries(incomingMap)) {
    if (!codigo || !rawVal || typeof rawVal !== "object") continue;
    const km = Number((rawVal as any).ultimoKm);
    if (!Number.isFinite(km) || km <= 0) continue;
    const fecha = typeof (rawVal as any).fechaUltimo === "string" ? (rawVal as any).fechaUltimo : "";
    const prev = result[codigo];
    const shouldReplace =
      forceOverwrite ||
      !prev ||
      km > (Number(prev.ultimoKm) || 0) ||
      (km === (Number(prev.ultimoKm) || 0) && fecha > (prev.fechaUltimo || ""));

    if (shouldReplace) {
      result[codigo] = {
        ultimoKm: Math.round(km),
        fechaUltimo: fecha || prev?.fechaUltimo || "",
        tallerMecanico: typeof (rawVal as any).tallerMecanico === "string"
          ? (rawVal as any).tallerMecanico
          : prev?.tallerMecanico,
        costoEstimado: typeof (rawVal as any).costoEstimado === "number"
          ? (rawVal as any).costoEstimado
          : prev?.costoEstimado,
        updatedAt: new Date().toISOString(),
      };
    }
  }
  return result;
}

// Ruta empaquetada (solo lectura en producción serverless)
const BUNDLED_FILE_PATH = path.join(process.cwd(), "db", "mantenimiento-config.json");

// Ruta escribible en tiempo de ejecución
function getRuntimeFilePath(): string {
  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.cwd().startsWith("/var/task")) {
    return path.join(os.tmpdir(), "rutago-mantenimiento-config.json");
  }
  return path.join(process.cwd(), "db", "mantenimiento-config.json");
}

// Configuración inicial pre-calibrada oficial para el Bus 01 del Socio Líder
const DEFAULT_CONFIGS: Record<string, BusMantenimientoConfig> = {
  "BUS-01": {
    busId: "BUS-01",
    moduloActivo: true,
    nivelControl: "TOTAL",
    decisionTomada: true,
    fechaDecision: "2026-09-21",
    origenDispositivo: "Socio Líder (José Leonardo Jaya Jaramillo)",
    combosPersonalizados: {},
    intervalosPersonalizados: {},
    updatedAt: new Date().toISOString(),
  },
};

const globalStore = globalThis as unknown as {
  __rutago_mantenimiento_configs__?: Record<string, BusMantenimientoConfig>;
};

function guardarEnArchivo(configs: Record<string, BusMantenimientoConfig>): void {
  const runtimePath = getRuntimeFilePath();
  try {
    const dir = path.dirname(runtimePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(runtimePath, JSON.stringify(configs, null, 2), "utf8");
  } catch (err: any) {
    if (err?.code === "EROFS") {
      try {
        const tmpPath = path.join(os.tmpdir(), "rutago-mantenimiento-config.json");
        fs.writeFileSync(tmpPath, JSON.stringify(configs, null, 2), "utf8");
        return;
      } catch {
        // Fallback en memoria
      }
    }
    console.warn("Aviso: Persistencia temporal en archivo no disponible, manteniendo en memoria:", err?.message || err);
  }
}

async function cargarConfiguracionesAsync(): Promise<Record<string, BusMantenimientoConfig>> {
  if (globalStore.__rutago_mantenimiento_configs__) {
    return globalStore.__rutago_mantenimiento_configs__;
  }

  let configs: Record<string, BusMantenimientoConfig> = { ...DEFAULT_CONFIGS };

  // 1. Intentar consultar desde PostgreSQL en la nube vía BusVT (SYS_CONFIG_MANTENIMIENTO) con timeout rápido
  const hasDbUrl = Boolean(
    process.env.DATABASE_URL ||
    process.env.POOLED_DATABASE_URL ||
    process.env.STAGING_POSTGRES_URL ||
    process.env.STAGING_PRISMA_DATABASE_URL
  );

  if (hasDbUrl) {
    try {
      const dbPromise = (db as any).busVT.findUnique({
        where: { codigo: "SYS_CONFIG_MANTENIMIENTO" },
      });
      const timeoutPromise = new Promise((_, reject) =>
        setTimeout(() => reject(new Error("DB timeout")), 2000)
      );
      const record = await Promise.race([dbPromise, timeoutPromise]);
      if (record?.frecuencias && typeof record.frecuencias === "object" && !Array.isArray(record.frecuencias)) {
        configs = { ...DEFAULT_CONFIGS, ...(record.frecuencias as Record<string, BusMantenimientoConfig>) };
        globalStore.__rutago_mantenimiento_configs__ = configs;
        return configs;
      }
    } catch {
      // Si la BD no está disponible o timeout, continuar con archivo
    }
  }

  // 2. Fallback a archivos en disco
  const runtimePath = getRuntimeFilePath();
  const pathsToTry = [runtimePath, BUNDLED_FILE_PATH];
  for (const p of pathsToTry) {
    try {
      if (fs.existsSync(p)) {
        const raw = fs.readFileSync(p, "utf8");
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          configs = { ...DEFAULT_CONFIGS, ...parsed };
          break;
        }
      }
    } catch {
      // Intentar siguiente ruta de respaldo
    }
  }

  globalStore.__rutago_mantenimiento_configs__ = configs;
  return configs;
}

async function guardarConfiguracionesAsync(configs: Record<string, BusMantenimientoConfig>): Promise<void> {
  globalStore.__rutago_mantenimiento_configs__ = configs;
  guardarEnArchivo(configs);

  const hasDbUrl = Boolean(
    process.env.DATABASE_URL ||
    process.env.POOLED_DATABASE_URL ||
    process.env.STAGING_POSTGRES_URL ||
    process.env.STAGING_PRISMA_DATABASE_URL
  );

  if (hasDbUrl) {
    try {
      const upsertPromise = (db as any).busVT.upsert({
        where: { codigo: "SYS_CONFIG_MANTENIMIENTO" },
        create: {
          codigo: "SYS_CONFIG_MANTENIMIENTO",
          nombre: "Sistema Config Mantenimiento (Global)",
          activo: false,
          frecuencias: configs,
        },
        update: {
          frecuencias: configs,
          activo: false,
        },
      });
      const timeoutPromise = new Promise((_, reject) =>
        setTimeout(() => reject(new Error("DB timeout")), 2500)
      );
      await Promise.race([upsertPromise, timeoutPromise]);
    } catch (dbErr) {
      console.warn("Aviso: Persistencia en PostgreSQL diferida o no disponible:", dbErr);
    }
  }
}

// GET /api/config/mantenimiento?busId=BUS-01
// Resuelve en cascada: Catálogo Maestro Global + Overrides de Unidad + Combos de Unidad
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const busId = searchParams.get("busId");
    const globalCatalog = searchParams.get("globalCatalog");

    const configs = await cargarConfiguracionesAsync();

    if (globalCatalog) {
      const globalCfg = configs["__GLOBAL_CATALOG__"];
      return NextResponse.json({
        success: true,
        data: globalCfg?.catalogoPersonalizado || null,
      });
    }

    if (busId) {
      const globalCfg = configs["__GLOBAL_CATALOG__"];
      const busConfig = configs[busId] || {
        busId,
        moduloActivo: busId === "BUS-01",
        nivelControl: busId === "BUS-01" ? "TOTAL" : "BASICO",
        decisionTomada: busId === "BUS-01",
        fechaDecision: new Date().toISOString().split("T")[0],
        combosPersonalizados: {},
        intervalosPersonalizados: {},
        updatedAt: new Date().toISOString(),
      };

      return NextResponse.json({
        success: true,
        data: {
          ...busConfig,
          catalogoGlobalOficial: globalCfg?.catalogoPersonalizado || null,
        },
      });
    }

    return NextResponse.json({
      success: true,
      data: configs,
    });
  } catch (error) {
    console.error("Error al consultar configuracion de mantenimiento:", error);
    return NextResponse.json(
      { success: false, message: "Error al consultar configuración" },
      { status: 500 }
    );
  }
}

// POST o PUT /api/config/mantenimiento
export async function PUT(req: NextRequest) {
  try {
    const body = await req.json();

    // Caso 1: Actualización global del Catálogo Maestro Oficial (SuperAdministrador)
    // Afecta a toda la cooperativa como plantilla de fábrica
    if (body.tipo === "GLOBAL_CATALOG" || body.catalogoGlobal) {
      const configs = await cargarConfiguracionesAsync();
      const catalogoGlobal = Array.isArray(body.catalogoGlobal) ? body.catalogoGlobal : [];

      configs["__GLOBAL_CATALOG__"] = {
        busId: "__GLOBAL_CATALOG__",
        moduloActivo: true,
        nivelControl: "TOTAL",
        decisionTomada: true,
        fechaDecision: new Date().toISOString().split("T")[0],
        catalogoPersonalizado: catalogoGlobal,
        origenDispositivo: "SuperAdministrador (PIN 9999)",
        updatedAt: new Date().toISOString(),
      };

      await guardarConfiguracionesAsync(configs);

      return NextResponse.json({
        success: true,
        data: catalogoGlobal,
        message: "Catálogo maestro oficial actualizado y sincronizado en servidor para toda la cooperativa",
      });
    }

    // Caso 2: Configuración individual y exclusiva de una unidad (Socio)
    // AISLAMIENTO GARANTIZADO: Solo modifica configs[busId]
    const {
      busId,
      moduloActivo,
      nivelControl,
      itemsActivos,
      intervalosPersonalizados,
      intervaloOverride, // { codigo: string, intervaloKm: number }
      combosPersonalizados,
      comboActualizado,
      comboEliminadoEstacionId,
      catalogoPersonalizado,
      estadoItems,
      estadoItemsForceOverwrite,
      estadoSanitizedVersion,
      decisionTomada,
      fechaDecision,
      origenDispositivo,
    } = body;

    if (!busId) {
      return NextResponse.json(
        { success: false, message: "busId es requerido" },
        { status: 400 }
      );
    }

    const configs = await cargarConfiguracionesAsync();
    const prev = configs[busId] || {
      busId,
      moduloActivo: false,
      nivelControl: "BASICO",
      decisionTomada: false,
      fechaDecision: new Date().toISOString().split("T")[0],
      combosPersonalizados: {},
      intervalosPersonalizados: {},
      updatedAt: new Date().toISOString(),
    };

    // Actualización de combos personalizados aislados para este bus
    const prevCombos = { ...(prev.combosPersonalizados || {}) };
    if (combosPersonalizados && typeof combosPersonalizados === "object") {
      Object.assign(prevCombos, combosPersonalizados);
    }
    if (comboActualizado && comboActualizado.estacionId) {
      prevCombos[comboActualizado.estacionId] = comboActualizado;
    }
    if (comboEliminadoEstacionId && prevCombos[comboEliminadoEstacionId]) {
      delete prevCombos[comboEliminadoEstacionId];
    }

    // Actualización de durabilidad e intervalos aislados para este bus
    const prevIntervalos = { ...(prev.intervalosPersonalizados || {}) };
    if (intervalosPersonalizados && typeof intervalosPersonalizados === "object") {
      Object.assign(prevIntervalos, intervalosPersonalizados);
    }
    if (intervaloOverride && intervaloOverride.codigo && typeof intervaloOverride.intervaloKm === "number") {
      prevIntervalos[intervaloOverride.codigo] = Math.max(100, Math.round(intervaloOverride.intervaloKm));
    }

    const updated: BusMantenimientoConfig = {
      ...prev,
      busId,
      moduloActivo: typeof moduloActivo === "boolean" ? moduloActivo : prev.moduloActivo,
      nivelControl:
        nivelControl === "TOTAL" || nivelControl === "MEDIO" || nivelControl === "BASICO"
          ? nivelControl
          : prev.nivelControl,
      itemsActivos: itemsActivos ? { ...(prev.itemsActivos || {}), ...itemsActivos } : prev.itemsActivos,
      intervalosPersonalizados: prevIntervalos,
      combosPersonalizados: prevCombos,
      catalogoPersonalizado: Array.isArray(catalogoPersonalizado)
        ? catalogoPersonalizado
        : prev.catalogoPersonalizado,
      estadoItems: estadoItems && typeof estadoItems === "object"
        ? mergeEstadoItemsServer(prev.estadoItems, estadoItems, Boolean(estadoItemsForceOverwrite))
        : prev.estadoItems,
      estadoSanitizedVersion: typeof estadoSanitizedVersion === "number" && Number.isFinite(estadoSanitizedVersion)
        ? (estadoItemsForceOverwrite
            ? Math.max(0, Math.round(estadoSanitizedVersion))
            : Math.max(Number(prev.estadoSanitizedVersion) || 0, Math.round(estadoSanitizedVersion)))
        : prev.estadoSanitizedVersion,
      decisionTomada: typeof decisionTomada === "boolean" ? decisionTomada : true,
      fechaDecision: fechaDecision || prev.fechaDecision || new Date().toISOString().split("T")[0],
      origenDispositivo: origenDispositivo || prev.origenDispositivo || "Cliente Web / Móvil",
      updatedAt: new Date().toISOString(),
    };

    configs[busId] = updated;
    await guardarConfiguracionesAsync(configs);

    return NextResponse.json({
      success: true,
      data: updated,
      message: `Configuración y personalizaciones de mantenimiento para ${busId} guardadas en servidor con éxito`,
    });
  } catch (error) {
    console.error("Error al guardar configuracion de mantenimiento:", error);
    return NextResponse.json(
      { success: false, message: error instanceof Error ? error.message : "Error al guardar" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  return PUT(req);
}
