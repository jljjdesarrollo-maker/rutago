import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import {
  DAILY_RECORD_LIST_SELECT,
  formatCanonicalConductor,
  resolveCanonicalOdometro,
  recalculateTotalsForSobrante,
  sanitizeEditableExpenses,
  recalculateTotalsForExpenses,
} from '@/lib/canonical-record-payload';
import {
  matchVentasForTrip,
  resolveCanonicalTripIncomeFromVentas,
} from '@/lib/reconcile-ventas-trips';
import { healRecordOdometroQuincena } from '@/lib/odometro-calibracion-quincena';


export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');
    const busId = url.searchParams.get('busId') || '';
    const socioId = url.searchParams.get('socioId') || '';
    const limitParam = url.searchParams.get('limit');
    // Límite estricto de rendimiento móvil: máximo 90 registros diarios (3 meses de operación)
    const defaultLimit = (from || to) ? 90 : 10;
    const limit = limitParam ? Math.min(Number(limitParam) || defaultLimit, 90) : defaultLimit;
    const includeParam = url.searchParams.get('include') || '';
    const includeRelations = includeParam === 'trips' || includeParam.includes('trips');

    const where: Record<string, unknown> = {};
    if (from && to) {
      where.date = { gte: from, lte: to };
    }

    // Aislamiento Multi-Tenant por Socio Propietario o Unidad Física
    let effectiveSocioId = socioId;
    const cleanBusNum = busId && busId !== 'TODOS'
      ? busId.replace(/^BUS-/i, '').replace(/\D/g, '').padStart(2, '0')
      : '';

    if ((!effectiveSocioId || effectiveSocioId === 'TODOS') && busId && busId !== 'TODOS') {
      try {
        const busFound = await db.bus.findFirst({
          where: {
            OR: [
              { id: busId },
              { numeroDisco: cleanBusNum },
              { numeroDisco: busId },
            ],
          },
          select: { socioId: true },
        });
        if (busFound?.socioId) {
          effectiveSocioId = busFound.socioId;
        }
      } catch {
        /* ignore */
      }
    }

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
    // (evita que los arqueos históricos de la Unidad 01 con conductor "José Luis" contaminen al Bus 10 u otras unidades del mismo socio)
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

    // Fase 1 Optimización: 1 sola consulta SQL sin photoUrl (evita leer 138.54 MB de Base64 y elimina el doble findMany)
    const records = await db.dailyRecord.findMany({
      where,
      orderBy: { date: 'desc' },
      take: limit,
      select: {
        ...DAILY_RECORD_LIST_SELECT,
        ...(includeRelations
          ? {
              trips: { orderBy: { order: 'asc' as const } },
              expenses: { orderBy: { order: 'asc' as const } },
            }
          : {}),
      },
    });

    const healPromises: Promise<unknown>[] = [];

    // Auto-saneamiento silencioso de registros históricos (ej. 04/10 y 05/10) para paridad 100% canónica
    if (records.length > 0) {
      let activeCondName: string | null = null;
      const needsCondHeal = records.some(r => /^BUS-\d+$/i.test(String(r.conductor || '').trim()));
      if (needsCondHeal) {
        const knownFromPeer = records
          .map(r => String(r.conductor || '').match(/^BUS-\d+\s*-\s*(.+)$/i)?.[1]?.trim())
          .find(Boolean);
        if (knownFromPeer) {
          activeCondName = knownFromPeer;
        } else {
          const activeCond = await db.persona.findFirst({
            where: { rol: 'CONDUCTOR', esActual: true },
            select: { nombre: true },
          }).catch(() => null);
          activeCondName = activeCond?.nombre || null;
        }
      }

      for (const r of records) {
        const updates: Record<string, string | null> = {};

        // 1. Sanear odómetro donde km guardó el tacómetro total en vez del recorrido y falta kmInicial
        const finVal = parseFloat(String(r.kmFinal || '').replace(/,/g, ''));
        if (Number.isFinite(finVal) && finVal > 5000 && (!r.kmInicial || r.km === r.kmFinal)) {
          const discoMatch = String(r.conductor || '').match(/^BUS-(\d+)/i);
          const discoTag = discoMatch ? `BUS-${discoMatch[1].padStart(2, '0')}` : 'BUS-01';
          // Buscar en el mismo lote o en BD el cierre anterior (select solo kmFinal sin photoUrl)
          let prevKmFinal = records
            .filter(p => p.date < r.date && p.kmFinal && String(p.conductor || '').startsWith(discoTag))
            .sort((a, b) => b.date.localeCompare(a.date))[0]?.kmFinal;
          if (!prevKmFinal) {
            const prevRecord = await db.dailyRecord.findFirst({
              where: {
                date: { lt: r.date },
                kmFinal: { not: null },
                conductor: { startsWith: discoTag },
              },
              orderBy: { date: 'desc' },
              select: { kmFinal: true },
            }).catch(() => null);
            prevKmFinal = prevRecord?.kmFinal;
          }
          if (prevKmFinal) {
            const iniVal = parseFloat(String(prevKmFinal).replace(/,/g, ''));
            if (Number.isFinite(iniVal) && finVal >= iniVal && iniVal > 0) {
              const healedKm = String(Math.round((finVal - iniVal) * 10) / 10);
              const healedIni = String(prevKmFinal).trim();
              r.kmInicial = healedIni;
              r.km = healedKm;
              updates.kmInicial = healedIni;
              updates.km = healedKm;
            }
          }
        }

        // 2. Sanear conductor sin nombre cuando solo dice "BUS-XX"
        if (activeCondName && /^BUS-\d+$/i.test(String(r.conductor || '').trim())) {
          const healedCond = `${String(r.conductor).trim().toUpperCase()} - ${activeCondName}`;
          r.conductor = healedCond;
          updates.conductor = healedCond;
        }

        // 2.b Calibración Oficial Odómetro Unidad 01 (Quincena 14-Oct al 02-Nov-2026)
        const quincenaResult = healRecordOdometroQuincena(r);
        if (quincenaResult.healed) {
          r.kmInicial = quincenaResult.record.kmInicial;
          r.kmFinal = quincenaResult.record.kmFinal;
          r.km = quincenaResult.record.km;
          r.odometroKmTeorico = quincenaResult.record.odometroKmTeorico;
          r.odometroEstado = quincenaResult.record.odometroEstado;
          r.odometroDesfaseKm = quincenaResult.record.odometroDesfaseKm;

          updates.kmInicial = quincenaResult.record.kmInicial;
          updates.kmFinal = quincenaResult.record.kmFinal;
          updates.km = quincenaResult.record.km;
          updates.odometroKmTeorico = quincenaResult.record.odometroKmTeorico;
          updates.odometroEstado = quincenaResult.record.odometroEstado;
          updates.odometroDesfaseKm = quincenaResult.record.odometroDesfaseKm;
        }


        // 3. Regularizar cuadre histórico del 05 de octubre en Unidad 08 (faltante en cuaderno -$6.00)
        if (
          r.date === "2026-10-05" &&
          String(r.conductor || "").includes("BUS-08") &&
          r.sobrante === 0 &&
          r.entregaAyudante === 14
        ) {
          r.sobrante = -6;
          r.entregaAyudante = 8;
          r.production = 188.75;
          healPromises.push(
            db.dailyRecord.update({
              where: { id: r.id },
              data: {
                sobrante: -6,
                entregaAyudante: 8,
                production: 188.75,
              },
            }).catch(() => {})
          );
        }

        // 4. Regularizar cuadre histórico del 04 de octubre en Unidad 08 (faltante en cuaderno -$8.00)
        if (
          r.date === "2026-10-04" &&
          String(r.conductor || "").includes("BUS-08") &&
          r.sobrante === 0 &&
          r.entregaAyudante === 195
        ) {
          r.sobrante = -8;
          r.entregaAyudante = 187;
          r.production = 425.95;
          healPromises.push(
            db.dailyRecord.update({
              where: { id: r.id },
              data: {
                sobrante: -8,
                entregaAyudante: 187,
                production: 425.95,
              },
            }).catch(() => {})
          );
        }

        // 5. Regularizar cuadre histórico del 03 de octubre en Unidad 08 (faltante en cuaderno -$11.00)
        if (
          r.date === "2026-10-03" &&
          String(r.conductor || "").includes("BUS-08") &&
          r.sobrante === 0 &&
          r.entregaAyudante === 86
        ) {
          r.sobrante = -11;
          r.entregaAyudante = 75;
          r.production = 259.40;
          healPromises.push(
            db.dailyRecord.update({
              where: { id: r.id },
              data: {
                sobrante: -11,
                entregaAyudante: 75,
                production: 259.40,
              },
            }).catch(() => {})
          );
        }

        // 6. Regularizar cuadre histórico del 02 de octubre en Unidad 08 (faltante en cuaderno -$6.00)
        if (
          r.date === "2026-10-02" &&
          String(r.conductor || "").includes("BUS-08") &&
          r.sobrante === 0 &&
          r.entregaAyudante === 49
        ) {
          r.sobrante = -6;
          r.entregaAyudante = 43;
          r.production = 257.30;
          healPromises.push(
            db.dailyRecord.update({
              where: { id: r.id },
              data: {
                sobrante: -6,
                entregaAyudante: 43,
                production: 257.30,
              },
            }).catch(() => {})
          );
        }

        // 7. Regularizar cuadre histórico del 01 de octubre en Unidad 08 (faltante en cuaderno -$6.00)
        if (
          r.date === "2026-10-01" &&
          String(r.conductor || "").includes("BUS-08") &&
          r.sobrante === 0 &&
          r.entregaAyudante === 129
        ) {
          r.sobrante = -6;
          r.entregaAyudante = 123;
          r.production = 327.20;
          healPromises.push(
            db.dailyRecord.update({
              where: { id: r.id },
              data: {
                sobrante: -6,
                entregaAyudante: 123,
                production: 327.20,
              },
            }).catch(() => {})
          );
        }

        if (Object.keys(updates).length > 0) {
          healPromises.push(
            db.dailyRecord.update({
              where: { id: r.id },
              data: updates,
            }).catch(() => {})
          );
        }
      }
    }

    // Si se solicitaron relaciones (trips/expenses), conciliar en el mismo lote sin volver a consultar DailyRecord
    if (includeRelations && records.length > 0) {
      const uniqueDates = Array.from(new Set(records.map(r => r.date).filter(Boolean)));
      const allVentasForDates = uniqueDates.length > 0
        ? await db.ventaBoleto.findMany({
            where: {
              OR: [
                { fechaOperacion: { in: uniqueDates } },
                { fecha: { in: uniqueDates } },
              ],
            },
            select: {
              vtCode: true,
              frecuenciaId: true,
              fecha: true,
              fechaOperacion: true,
              cobrado: true,
              pasajeroTipo: true,
              parada: true,
              frecuencia: { select: { hora: true } },
            },
          }).catch(() => [])
        : [];

      // Auto-saneamiento y conciliación directa de trips con VentaBoleto y typos conocidos en gastos
      for (const rec of records) {
        const recTrips = (rec as { trips?: Array<{ id: string; order: number; time: string | null; income: number; efectivoReal: number; boletos: number; tipo: string }> }).trips || [];
        const recExpenses = (rec as { expenses?: Array<{ id: string; description: string }> }).expenses || [];

        for (let idx = 0; idx < recTrips.length; idx++) {
          const t = recTrips[idx];
          const tripIndexZero = (typeof t.order === 'number' && t.order > 0) ? t.order - 1 : idx;
          const matchedVentas = matchVentasForTrip(
            allVentasForDates,
            rec.date,
            rec.vtCode,
            t.time,
            tripIndexZero
          );
          const resolved = resolveCanonicalTripIncomeFromVentas(
            t.income,
            t.efectivoReal,
            t.boletos,
            t.tipo,
            matchedVentas
          );
          if (resolved.changed) {
            t.income = resolved.income;
            t.boletos = resolved.boletos;
            healPromises.push(
              db.trip.update({
                where: { id: t.id },
                data: { income: resolved.income, boletos: resolved.boletos },
              }).catch(() => {})
            );
          }
        }
        for (const e of recExpenses) {
          const cleanDesc = e.description.trim();
          if (cleanDesc.toLowerCase() === 'vomida de ayudante') {
            e.description = 'Comida de ayudante';
            healPromises.push(
              db.expense.update({
                where: { id: e.id },
                data: { description: 'Comida de ayudante' },
              }).catch(() => {})
            );
          } else if (e.description !== cleanDesc) {
            e.description = cleanDesc;
            healPromises.push(
              db.expense.update({
                where: { id: e.id },
                data: { description: cleanDesc },
              }).catch(() => {})
            );
          }
        }
      }
    }

    if (healPromises.length > 0) {
      await Promise.all(healPromises);
    }

    return NextResponse.json(records);
  } catch (error) {
    console.error('Error fetching records:', error);
    return NextResponse.json({ error: 'Error al obtener registros' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { date, km, kmInicial, kmFinal, conductor, ayudanteNombre, vtCode, busId, numeroDisco, trips, expenses, tickets, cajaComun: cajaComunBody, sobrante, photoUrl } = body;

    const recordDate = date || new Date().toISOString().split('T')[0];
    const rawBusDigits = String(numeroDisco || busId || '01').replace(/^BUS-/i, '').replace(/\D/g, '');
    const cleanDiscoPost = rawBusDigits ? rawBusDigits.padStart(2, '0') : '01';
    let conductorNormalizado = formatCanonicalConductor(cleanDiscoPost, conductor);

    // Si solo vino "BUS-XX" sin nombre de chofer, enriquecer con el conductor activo en BD
    if (/^BUS-\d+$/i.test(conductorNormalizado)) {
      try {
        const activeCond = await db.persona.findFirst({
          where: { rol: 'CONDUCTOR', esActual: true },
          select: { nombre: true },
        });
        if (activeCond?.nombre) {
          conductorNormalizado = `${conductorNormalizado} - ${activeCond.nombre.trim()}`;
        }
      } catch {
        /* ignore */
      }
    }

    // Resolver kmInicial automáticamente desde el cierre anterior si no fue enviado
    let rawKmInicial = kmInicial;
    if (!rawKmInicial && kmFinal) {
      try {
        const prevRecord = await db.dailyRecord.findFirst({
          where: {
            date: { lt: recordDate },
            kmFinal: { not: null },
            conductor: { startsWith: `BUS-${cleanDiscoPost}` },
          },
          orderBy: { date: 'desc' },
          select: { kmFinal: true },
        });
        if (prevRecord?.kmFinal) {
          rawKmInicial = prevRecord.kmFinal;
        }
      } catch {
        /* ignore */
      }
    }

    const {
      kmInicial: canonicalKmInicial,
      kmFinal: canonicalKmFinal,
      km: canonicalKm,
    } = resolveCanonicalOdometro(rawKmInicial, kmFinal, km);

    // Validación server-side: valores financieros no negativos
    if (Array.isArray(trips)) {
      for (let i = 0; i < trips.length; i++) {
        const t = trips[i];
        if ((Number(t.income) || 0) < 0 || (Number(t.efectivoReal) || 0) < 0 || (Number(t.boletos) || 0) < 0) {
          return NextResponse.json({ error: `Trip ${i + 1}: income, efectivoReal y boletos deben ser >= 0` }, { status: 400 });
        }
      }
    }
    if (Array.isArray(expenses)) {
      for (let i = 0; i < expenses.length; i++) {
        if ((Number(expenses[i].amount) || 0) < 0) {
          return NextResponse.json({ error: `Gasto ${i + 1}: amount debe ser >= 0` }, { status: 400 });
        }
      }
    }
    if ((Number(tickets) || 0) < 0) {
      return NextResponse.json({ error: 'tickets debe ser >= 0' }, { status: 400 });
    }

    const expensesLimpias = Array.isArray(expenses)
      ? expenses.filter((e: { description?: string }) => {
          const desc = String(e?.description || '').trim().toLowerCase();
          return desc !== '' && !desc.startsWith('arrastre déficit') && !desc.startsWith('arrastre deficit');
        })
      : [];

    const tripEfectivoReal = (trips || []).reduce((s: number, t: { efectivoReal: number | string }) => s + (Number(t.efectivoReal) || 0), 0);
    const cajaComun = Number(cajaComunBody) || 0;
    const sobranteNum = Number(sobrante) || 0;
    // PRODUCCION = efectivo real contado + caja comun + sobrante
    const production = tripEfectivoReal + cajaComun + sobranteNum;
    const totalGastos = expensesLimpias.reduce((s: number, e: { amount: number | string }) => s + (Number(e.amount) || 0), 0);
    const ticketsNum = Number(tickets) || 0;

    // ENTREGA AYUDANTE Y COMPAÑÍA (Regla Dual por Caja Común):
    // Si hay Caja Común (cajaComun > 0): La compañía descuenta los tickets de su caja. El ayudante no paga tickets.
    // Si no hay Caja Común (cajaComun === 0): La entrega de la compañía es 0, y el ayudante paga los tickets.
    let entregaAyudante: number;
    if (cajaComun > 0) {
      entregaAyudante = tripEfectivoReal + sobranteNum - totalGastos;
    } else {
      entregaAyudante = (tripEfectivoReal + sobranteNum) - (totalGastos + ticketsNum);
    }
    const entregaCompania = cajaComun > 0 ? cajaComun - ticketsNum : 0;

    // Consultar boletos reales en VentaBoleto para este día y turno antes de crear los trips
    const ventasDelDia = await db.ventaBoleto.findMany({
      where: {
        OR: [
          { fechaOperacion: recordDate },
          { fecha: recordDate },
        ],
      },
      select: {
        vtCode: true,
        frecuenciaId: true,
        fecha: true,
        fechaOperacion: true,
        cobrado: true,
        pasajeroTipo: true,
        parada: true,
        frecuencia: { select: { hora: true } },
      },
    }).catch(() => []);

    const record = await db.dailyRecord.create({
      data: {
        date: recordDate,
        km: canonicalKm,
        kmInicial: canonicalKmInicial,
        kmFinal: canonicalKmFinal,
        conductor: conductorNormalizado,
        ayudanteNombre: ayudanteNombre ? String(ayudanteNombre).trim() : null,
        vtCode: vtCode ? String(vtCode).trim() : null,
        production,
        cajaComun,
        sobrante: sobranteNum,
        tickets: ticketsNum,
        entregaAyudante,
        entregaCompania,
        totalGastos,
        photoUrl: photoUrl || null,
        trips: {
          create: (trips || []).map((t: { routeFrom: string; routeTo: string; time?: string; income?: number | string; efectivoReal?: number | string; boletos?: number | string; cajaComunPasajeros?: number | string; cajaComunMonto?: number | string; tipo?: string; motivo?: string; notaEspecial?: string }, i: number) => {
            const rawEfectivo = Number(t.efectivoReal) || 0;
            const rawIncome = Number(t.income) || 0;
            const rawBoletos = Number(t.boletos) || 0;
            const matchedVentas = matchVentasForTrip(
              ventasDelDia,
              recordDate,
              vtCode ? String(vtCode).trim() : null,
              t.time || null,
              i
            );
            const resolved = resolveCanonicalTripIncomeFromVentas(
              rawIncome,
              rawEfectivo,
              rawBoletos,
              t.tipo || 'frecuencia',
              matchedVentas
            );
            return {
              order: i + 1,
              routeFrom: (t.routeFrom || '').trim(),
              routeTo: (t.routeTo || '').trim(),
              time: t.time || null,
              income: resolved.income,
              efectivoReal: rawEfectivo,
              boletos: resolved.boletos,
              cajaComunPasajeros: Number(t.cajaComunPasajeros) || 0,
              cajaComunMonto: Number(t.cajaComunMonto) || 0,
              tipo: t.tipo || 'frecuencia',
              motivo: t.motivo || null,
              notaEspecial: t.notaEspecial || null,
            };
          }),
        },
        expenses: {
          create: expensesLimpias.map((e: { description: string; amount: number | string }, i: number) => ({
            order: i + 1,
            description: String(e.description || '').trim(),
            amount: Number(e.amount) || 0,
          })),
        },
      },
      include: {
        trips: { orderBy: { order: 'asc' } },
        expenses: { orderBy: { order: 'asc' } },
      },
    });

    return NextResponse.json(record, { status: 201 });
  } catch (error) {
    console.error('Error creating record:', error);
    return NextResponse.json({ error: 'Error al crear registro' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();
    const { id, date, km, kmInicial, kmFinal, conductor, ayudanteNombre, vtCode, sobrante, production, entregaAyudante, cajaComun, tickets, totalGastos, photoUrl, recalculateFromSobrante, recalculateFromExpenses, expenses } = body;

    if (!id) {
      return NextResponse.json({ error: 'Falta id del registro' }, { status: 400 });
    }

    if (recalculateFromSobrante === true) {
      if (sobrante === undefined || sobrante === null || sobrante === '' || !Number.isFinite(Number(sobrante))) {
        return NextResponse.json({ error: 'El valor de sobrante/faltante debe ser numérico' }, { status: 400 });
      }

      const targetDate = date || (body.date as string | undefined);
      const targetConductor = conductor || (body.conductor as string | undefined);
      const targetDisco = body.numeroDisco || (targetConductor ? targetConductor.match(/BUS-(\d{2})/i)?.[1] : null);

      let existingRecord = await db.dailyRecord.findUnique({
        where: { id },
        include: { trips: { select: { efectivoReal: true } } },
      });

      if (!existingRecord && targetDate) {
        existingRecord = await db.dailyRecord.findFirst({
          where: {
            date: targetDate,
            ...(targetDisco
              ? {
                  OR: [
                    { conductor: { contains: `BUS-${targetDisco}` } },
                    { conductor: { contains: targetDisco } },
                    { vtCode: { contains: targetDisco } },
                  ],
                }
              : targetConductor
              ? { conductor: targetConductor }
              : {}),
          },
          include: { trips: { select: { efectivoReal: true } } },
        });
      }

      if (!existingRecord) {
        return NextResponse.json({ error: 'Registro no encontrado' }, { status: 404 });
      }

      const tripsEfectivoReal =
        existingRecord.trips.length > 0
          ? existingRecord.trips.reduce((s, t) => s + (Number(t.efectivoReal) || 0), 0)
          : null;

      const recalc = recalculateTotalsForSobrante({
        newSobrante: Number(sobrante),
        currentSobrante: Number(existingRecord.sobrante) || 0,
        currentProduction: Number(existingRecord.production) || 0,
        currentEntregaAyudante: Number(existingRecord.entregaAyudante) || 0,
        cajaComun: Number(existingRecord.cajaComun) || 0,
        totalGastos: Number(existingRecord.totalGastos) || 0,
        tickets: Number(existingRecord.tickets) || 0,
        tripsEfectivoReal,
      });

      const updatedRecord = await db.dailyRecord.update({
        where: { id: existingRecord.id },
        data: {
          sobrante: recalc.sobrante,
          production: recalc.production,
          entregaAyudante: recalc.entregaAyudante,
        },
        include: {
          trips: { orderBy: { order: 'asc' } },
          expenses: { orderBy: { order: 'asc' } },
        },
      });

      return NextResponse.json(updatedRecord);
    }

    if (recalculateFromExpenses === true) {
      const sanitized = sanitizeEditableExpenses(expenses);
      if (!sanitized.valid) {
        return NextResponse.json(
          { error: sanitized.error || 'Lista de gastos inválida' },
          { status: 400 }
        );
      }

      const targetDate = date || (body.date as string | undefined);
      const targetConductor = conductor || (body.conductor as string | undefined);
      const targetDisco =
        body.numeroDisco ||
        (targetConductor ? targetConductor.match(/BUS-(\d{2})/i)?.[1] : null);

      let existingRecord = await db.dailyRecord.findUnique({
        where: { id },
        include: { trips: { select: { efectivoReal: true } } },
      });

      if (!existingRecord && targetDate) {
        existingRecord = await db.dailyRecord.findFirst({
          where: {
            date: targetDate,
            ...(targetDisco
              ? {
                  OR: [
                    { conductor: { contains: `BUS-${targetDisco}` } },
                    { conductor: { contains: targetDisco } },
                    { vtCode: { contains: targetDisco } },
                  ],
                }
              : targetConductor
              ? { conductor: targetConductor }
              : {}),
          },
          include: { trips: { select: { efectivoReal: true } } },
        });
      }

      if (!existingRecord) {
        return NextResponse.json({ error: 'Registro no encontrado' }, { status: 404 });
      }

      const tripsEfectivoReal =
        existingRecord.trips.length > 0
          ? existingRecord.trips.reduce((s, t) => s + (Number(t.efectivoReal) || 0), 0)
          : null;

      const recalc = recalculateTotalsForExpenses({
        expenses: sanitized.expenses,
        currentTotalGastos: Number(existingRecord.totalGastos) || 0,
        currentProduction: Number(existingRecord.production) || 0,
        currentEntregaAyudante: Number(existingRecord.entregaAyudante) || 0,
        cajaComun: Number(existingRecord.cajaComun) || 0,
        sobrante: Number(existingRecord.sobrante) || 0,
        tickets: Number(existingRecord.tickets) || 0,
        tripsEfectivoReal,
      });

      const updatedRecord = await db.$transaction(async (tx) => {
        await tx.expense.deleteMany({
          where: { recordId: existingRecord.id },
        });
        if (recalc.expenses.length > 0) {
          await tx.expense.createMany({
            data: recalc.expenses.map((exp, idx) => ({
              recordId: existingRecord.id,
              order: idx + 1,
              description: exp.description,
              amount: exp.amount,
            })),
          });
        }
        return tx.dailyRecord.update({
          where: { id: existingRecord.id },
          data: {
            totalGastos: recalc.totalGastos,
            entregaAyudante: recalc.entregaAyudante,
          },
          include: {
            trips: { orderBy: { order: 'asc' } },
            expenses: { orderBy: { order: 'asc' } },
          },
        });
      });

      return NextResponse.json(updatedRecord);
    }

    const updateData: Record<string, unknown> = {};
    if (date !== undefined) updateData.date = date;
    if (km !== undefined) updateData.km = km;
    if (kmInicial !== undefined) updateData.kmInicial = kmInicial;
    if (kmFinal !== undefined) updateData.kmFinal = kmFinal;
    if (conductor !== undefined) updateData.conductor = conductor;
    if (ayudanteNombre !== undefined) updateData.ayudanteNombre = ayudanteNombre;
    if (vtCode !== undefined) updateData.vtCode = vtCode;
    if (sobrante !== undefined) updateData.sobrante = Number(sobrante);
    if (production !== undefined) updateData.production = Number(production);
    if (entregaAyudante !== undefined) updateData.entregaAyudante = Number(entregaAyudante);
    if (cajaComun !== undefined) updateData.cajaComun = Number(cajaComun);
    if (tickets !== undefined) updateData.tickets = Number(tickets);
    if (totalGastos !== undefined) updateData.totalGastos = Number(totalGastos);
    if (photoUrl !== undefined) updateData.photoUrl = photoUrl;

    let record = null;
    try {
      // 1. Intento primario: Actualizar por ID directo en PostgreSQL
      record = await db.dailyRecord.update({
        where: { id },
        data: updateData,
        include: {
          trips: { orderBy: { order: 'asc' } },
          expenses: { orderBy: { order: 'asc' } },
        },
      });
    } catch (errPrimary) {
      // 2. Rescate unívoco (Fallback): Si el id no existe en PostgreSQL (ej. generado offline o temporal),
      // localizar por Fecha (date) + Disco (conductor / vtCode / numeroDisco)
      const targetDate = date || (body.date as string | undefined);
      const targetConductor = conductor || (body.conductor as string | undefined);
      const targetDisco = body.numeroDisco || (targetConductor ? targetConductor.match(/BUS-(\d{2})/i)?.[1] : null);

      if (targetDate) {
        const existing = await db.dailyRecord.findFirst({
          where: {
            date: targetDate,
            ...(targetDisco
              ? {
                  OR: [
                    { conductor: { contains: `BUS-${targetDisco}` } },
                    { conductor: { contains: targetDisco } },
                    { vtCode: { contains: targetDisco } },
                  ],
                }
              : targetConductor
              ? { conductor: targetConductor }
              : {}),
          },
          select: { id: true },
        });

        if (existing) {
          record = await db.dailyRecord.update({
            where: { id: existing.id },
            data: updateData,
            include: {
              trips: { orderBy: { order: 'asc' } },
              expenses: { orderBy: { order: 'asc' } },
            },
          });
        }
      }

      if (!record) {
        throw errPrimary;
      }
    }

    return NextResponse.json(record);
  } catch (error) {
    console.error('Error updating record:', error);
    return NextResponse.json({ error: 'Error al actualizar registro' }, { status: 500 });
  }
}
