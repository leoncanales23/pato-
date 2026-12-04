// Módulo VERIFICACIÓN DE TÚNELES.
// Digitaliza el procedimiento en papel: hoja por túnel con la lista del pedido,
// punto AZUL = 1ª verificación, punto NEGRO = confirmado físicamente en el túnel, "?" = duda.
// Regla: nunca se inventan códigos, pedidos ni conteos. Lo dudoso queda como "confirmar".
import { uid, nowISO, hoyLocal } from './control.js';

export const LARGO_CODIGO = 14;

export function nuevaVerificacion(usuario) {
  const ahora = nowISO();
  return {
    id: uid(), tipo: 'verificacion', fecha: hoyLocal(), exportador: '', variedad: '', mercado: '',
    estado: 'ABIERTA', tuneles: [], pallets: [], escaneos: [], ordenCarga: null,
    creadoPor: usuario?.nombre || '', creadoEn: ahora, actualizadoEn: ahora, actualizadoPor: usuario?.nombre || '',
    historial: [{ id: uid(), fecha: ahora, usuario: usuario?.nombre || '', accion: 'CREADA', detalle: 'Verificación creada' }],
  };
}

// tunel: { numero: '1', pedido: '2866', totalPallets: 20|null, totalCajas: 2400|null }
export function nuevoTunel(numero, pedido = '', totalPallets = null, totalCajas = null) {
  return { id: uid(), numero: String(numero), pedido: String(pedido || ''), totalPallets, totalCajas };
}

export function nuevoPalletLista({ codigo, tunel, inspeccion = '', envase = '', etiqueta = '', cajas = null, variedad = '' }) {
  return {
    id: uid(), codigo: String(codigo).trim(), tunel: String(tunel), inspeccion: String(inspeccion || ''),
    envase: String(envase || ''), etiqueta: String(etiqueta || '').trim(), variedad: String(variedad || ''),
    cajas: cajas === '' || cajas == null ? null : Number(cajas),
    azul: null, negro: null, duda: false, obs: '', resolucion: '',
  };
}

// Extrae un código de pallet desde lo leído por el escáner o tecleado.
// Si el texto trae más dígitos (prefijos GS1, etc.) busca un código de la lista dentro del texto.
export function normalizarCodigo(texto, codigosConocidos = []) {
  const dig = String(texto || '').replace(/\D/g, '');
  if (dig.length === LARGO_CODIGO) return dig;
  const hit = codigosConocidos.find((c) => dig.includes(c));
  if (hit) return hit;
  return dig; // se devuelve tal cual: si no tiene 14 dígitos se informa, nunca se completa
}

// "2866-2" es una parte del pedido 2866: se compara por número base.
export const pedidoBase = (p) => { const t = String(p || '').trim(); const m = t.match(/^(\d+)\s*[-/]\s*\d+$/); return m ? m[1] : t; };

export const serieDe = (codigo) => (String(codigo).length === LARGO_CODIGO ? String(codigo).slice(8, 12) : '');

const moda = (arr) => {
  const m = new Map();
  arr.forEach((x) => x && m.set(x, (m.get(x) || 0) + 1));
  let best = null, n = 0;
  for (const [k, v] of m) if (v > n) { best = k; n = v; }
  return best;
};

// 1ª revisión (punto AZUL): el supervisor recibe el pallet desde la bodega de frío y la app
// le indica a qué túnel/columna va según las hojas del pedido (número a escribir con plumón).
export function evaluarAsignacion(v, codigo) {
  if (codigo.length !== LARGO_CODIGO) return { tipo: 'INVALIDO', msg: `Código con ${codigo.length} dígitos (se esperan ${LARGO_CODIGO}). Vuelva a leer la etiqueta.` };
  const enLista = v.pallets.filter((p) => p.codigo === codigo);
  if (enLista.length === 0) return { tipo: 'NO_EN_LISTA', msg: 'Pallet NO está en ninguna hoja del pedido. Apartar y consultar.' };
  if (enLista.length > 1) return { tipo: 'DUPLICADO', msg: `Código aparece en ${enLista.length} hojas (túneles ${enLista.map((p) => p.tunel).join(', ')}). Consultar antes de asignar.` };
  const p = enLista[0];
  const t = v.tuneles.find((x) => x.numero === p.tunel);
  return { tipo: 'OK', pallet: p, asignar: p.tunel, msg: `Escribir ${p.tunel} en el esquinero · Pedido ${t?.pedido || 'CONFIRMAR'}` };
}

// 2ª revisión (punto NEGRO): resultado de un escaneo dentro de un túnel.
export function evaluarEscaneo(v, codigo, tunelActual) {
  if (codigo.length !== LARGO_CODIGO) return { tipo: 'INVALIDO', msg: `Código con ${codigo.length} dígitos (se esperan ${LARGO_CODIGO}). Vuelva a leer la etiqueta.` };
  const enLista = v.pallets.filter((p) => p.codigo === codigo);
  if (enLista.length === 0) return { tipo: 'NO_EN_LISTA', msg: 'Pallet NO está en la lista del pedido. No cargar sin confirmar.' };
  if (enLista.length > 1) return { tipo: 'DUPLICADO', msg: `Código aparece ${enLista.length} veces en la lista (túneles ${enLista.map((p) => p.tunel).join(', ')}).` };
  const p = enLista[0];
  if (p.tunel !== String(tunelActual)) {
    const tA = v.tuneles.find((t) => t.numero === String(tunelActual)), tP = v.tuneles.find((t) => t.numero === p.tunel);
    const otroPedido = tA && tP && pedidoBase(tA.pedido) !== pedidoBase(tP.pedido);
    return { tipo: 'OTRO_TUNEL', pallet: p, msg: `Este pallet está en la hoja del túnel ${p.tunel}${otroPedido ? ` (pedido ${tP.pedido}, distinto)` : ''}, no del ${tunelActual}.` };
  }
  return { tipo: 'OK', pallet: p, msg: 'En lista de este túnel.' };
}

// Validación completa (PASO 2 del procedimiento).
export function validar(v) {
  const porTunel = v.tuneles.map((t) => {
    const ps = v.pallets.filter((p) => p.tunel === t.numero);
    const cajas = ps.reduce((s, p) => s + (p.cajas || 0), 0);
    const cajasDesconocidas = ps.some((p) => p.cajas == null);
    const etqMayor = moda(ps.map((p) => p.etiqueta));
    const serieMayor = moda(ps.map((p) => serieDe(p.codigo)));
    return {
      ...t, pallets: ps.length, cajas, cajasDesconocidas,
      cuadra: t.totalPallets == null ? null : t.totalPallets === ps.length && (t.totalCajas == null || t.totalCajas === cajas),
      azul: ps.filter((p) => p.azul).length, negro: ps.filter((p) => p.negro).length,
      etiquetaDistinta: ps.filter((p) => p.etiqueta && etqMayor && p.etiqueta !== etqMayor),
      serieDistinta: ps.filter((p) => serieMayor && serieDe(p.codigo) !== serieMayor),
      etqMayor, serieMayor,
    };
  });
  const cods = v.pallets.map((p) => p.codigo);
  const duplicados = [...new Set(cods.filter((c, i) => cods.indexOf(c) !== i))];
  const largoMalo = v.pallets.filter((p) => p.codigo.length !== LARGO_CODIGO);
  const sinAzul = v.pallets.filter((p) => !p.azul);
  const sinNegro = v.pallets.filter((p) => !p.negro);
  const dudas = v.pallets.filter((p) => p.duda);
  const pedidos = [...new Set(v.tuneles.map((t) => pedidoBase(t.pedido)).filter(Boolean))];
  const sinPedido = v.tuneles.filter((t) => !t.pedido);
  const total = { pallets: v.pallets.length, cajas: v.pallets.reduce((s, p) => s + (p.cajas || 0), 0) };
  // Pendientes = lo que impide declarar "verificado": sin marca negra, duda abierta, observación sin resolver.
  const pendientes = v.pallets.filter((p) => !p.negro || p.duda || (p.obs && !p.resolucion));
  return { porTunel, duplicados, largoMalo, sinAzul, sinNegro, dudas, pedidos, sinPedido, total, pendientes };
}

// Observaciones automáticas por pallet (se suman a las escritas por el usuario).
export function observacionesAuto(v, val = validar(v)) {
  const o = new Map();
  const add = (p, t) => o.set(p.id, [...(o.get(p.id) || []), t]);
  val.porTunel.forEach((t) => {
    t.etiquetaDistinta.forEach((p) => add(p, `Etiqueta ${p.etiqueta} distinta al resto (${t.etqMayor})`));
    t.serieDistinta.forEach((p) => add(p, `Serie ${serieDe(p.codigo)} en túnel de serie ${t.serieMayor}`));
  });
  v.pallets.forEach((p) => {
    if (val.duplicados.includes(p.codigo)) add(p, 'Código duplicado en la lista');
    if (p.duda) add(p, 'Marcado "?"');
    if (!p.azul) add(p, 'Sin asignación a túnel (azul)');
    else if (!p.negro) add(p, 'Sin confirmación en túnel (negro)');
  });
  return o;
}

const fmt = (n) => Number(n).toLocaleString('es-CL');
const fechaCL = (iso) => { const [y, m, d] = String(iso).split('-'); return `${d}-${m}-${y}`; };

export function mensajeSupervisor(v, val = validar(v)) {
  const L = [];
  L.push(`Verificación de túneles · ${fechaCL(v.fecha)} · ${v.variedad || '[variedad]'} · ${v.mercado || '[mercado]'} · ${v.exportador || '[exportador]'}`);
  val.porTunel.forEach((t) => {
    const ok = t.pallets > 0 && t.negro === t.pallets && (t.cuadra !== false);
    L.push(`${ok ? '✅' : '⚠️'} Túnel ${t.numero} (Pedido ${t.pedido || 'CONFIRMAR'}): ${t.pallets} pallets, ${fmt(t.cajas)} cajas`);
  });
  const todoNegro = val.sinNegro.length === 0;
  L.push(`Total: ${val.total.pallets} pallets / ${fmt(val.total.cajas)} cajas. ${todoNegro ? 'Verificados en hoja y en túnel.' : `${val.sinNegro.length} pallets sin confirmar en túnel.`} ${val.duplicados.length ? `DUPLICADOS: ${val.duplicados.join(', ')}.` : 'Sin duplicados.'}`);
  const obs = [];
  v.pallets.forEach((p) => { if (p.obs) obs.push(`• ${p.codigo} (T${p.tunel}): ${p.obs}${p.resolucion ? ` → ${p.resolucion}` : ' → PENDIENTE'}`); });
  val.porTunel.forEach((t) => { if (t.cuadra === false) obs.push(`• Túnel ${t.numero}: conteo no cuadra con Total general de la hoja (${t.totalPallets} / ${fmt(t.totalCajas ?? 0)}).`); });
  if (val.pedidos.length > 1) obs.push(`• Pedidos distintos entre túneles (${v.tuneles.map((t) => `T${t.numero}: ${t.pedido}`).join(', ')}). Confirmar orden de carga.`);
  if (obs.length) { L.push('Observaciones:'); L.push(...obs); }
  L.push('Adjunto planilla con el detalle por pallet.');
  return L.join('\n');
}

// Orden de carga: agrupa por pedido/túnel en el orden indicado por el supervisor.
// Los pallets pendientes quedan fuera de la lista hasta que se confirmen.
export function ordenDeCarga(v, ordenTuneles) {
  const val = validar(v);
  const pend = new Set(val.pendientes.map((p) => p.id));
  const lista = [], retenidos = [];
  ordenTuneles.forEach((num) => {
    v.pallets.filter((p) => p.tunel === String(num)).forEach((p) => (pend.has(p.id) ? retenidos : lista).push(p));
  });
  return { lista: lista.map((p, i) => ({ pos: i + 1, ...p })), retenidos };
}

// ---------------- Importación ----------------
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const COLS = {
  tunel: ['tunel'],
  pedido: ['respedido', 'pedido', 'recpedido'],
  inspeccion: ['numeroinspeccion', 'ninspeccion', 'inspeccion', 'nroinspeccion'],
  pallet: ['pallet', 'codigopallet', 'folio'],
  envase: ['envase'],
  etiqueta: ['etiqueta'],
  variedad: ['grupovariedad', 'variedad'],
  cajas: ['sumadecantidadembalada', 'cajas', 'cantidadembalada', 'cantidad'],
  mercado: ['mercadoprincipal', 'mercado'],
};

// filas: matriz de celdas (como sale de una hoja Excel). Detecta la fila de encabezados,
// lee el recuadro superior (Exportador / Res.Pedido) y aplica "relleno hacia abajo" a las
// columnas agrupadas del reporte (Inspección, Etiqueta, Variedad, Envase), como en la hoja impresa.
export function parsearFilas(filas) {
  const meta = { exportador: '', pedido: '', mercado: '' };
  let hIdx = -1, map = {};
  for (let i = 0; i < filas.length; i++) {
    const r = filas[i].map(norm);
    r.forEach((c, j) => {
      if (c === 'exportador' && filas[i][j + 1]) meta.exportador = String(filas[i].slice(j + 1).find((x) => x) || '');
      if ((c === 'respedido' || c === 'recpedido') && filas[i].slice(j + 1).find((x) => x)) meta.pedido = String(filas[i].slice(j + 1).find((x) => x));
    });
    const iPal = r.findIndex((c) => COLS.pallet.includes(c));
    if (iPal >= 0 && hIdx < 0) {
      hIdx = i;
      for (const [k, alias] of Object.entries(COLS)) {
        const j = r.findIndex((c) => alias.includes(c));
        if (j >= 0) map[k] = j;
      }
      break;
    }
  }
  if (hIdx < 0) throw new Error('No se encontró la columna "Pallet" en el archivo.');
  const out = [];
  const ignoradas = [];
  const prev = {};
  let totalHoja = null;
  for (let i = hIdx + 1; i < filas.length; i++) {
    const f = filas[i] || [];
    const txt = f.map((c) => String(c ?? '')).join(' ').toLowerCase();
    if (!txt.trim()) { if (out.length) break; continue; } // fin de la tabla (debajo puede haber resúmenes)
    const get = (k) => (map[k] == null ? '' : f[map[k]]);
    if (txt.includes('total general')) {
      const nums = f.map((c) => Number(String(c ?? '').replace(/\./g, ''))).filter((n) => Number.isFinite(n) && n > 0);
      if (nums.length >= 2) totalHoja = { pallets: nums[nums.length - 2], cajas: nums[nums.length - 1] };
      continue;
    }
    const cod = String(get('pallet') ?? '').replace(/\D/g, '');
    if (!cod) continue;
    if (cod.length < 8) { ignoradas.push({ fila: i + 1, valor: String(get('pallet')) }); continue; }
    const fila = {};
    for (const k of ['tunel', 'pedido', 'inspeccion', 'envase', 'etiqueta', 'variedad', 'mercado']) {
      const val = String(get(k) ?? '').trim();
      fila[k] = val || prev[k] || '';
      if (val) prev[k] = val;
    }
    const cj = String(get('cajas') ?? '').replace(/\./g, '').trim();
    out.push({ ...fila, codigo: cod, cajas: cj === '' ? null : Number(cj) });
  }
  if (!meta.mercado) meta.mercado = out.find((r) => r.mercado)?.mercado || '';
  return { meta, filas: out, totalHoja, ignoradas };
}

// Texto pegado: un código por línea (o separados por espacio/coma).
export function parsearTexto(txt) {
  return String(txt).split(/[\s,;]+/).map((s) => s.replace(/\D/g, '')).filter(Boolean);
}
