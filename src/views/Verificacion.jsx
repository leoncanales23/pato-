// Verificación de túneles: Hojas (importar) · Escanear · Hoja (marcas) · Validación · Reporte · Carga.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../App.jsx';
import { repo } from '../data/store.js';
import { puede } from '../auth/permissions.js';
import { Modal, Toast } from '../components/ui.jsx';
import Escaner from '../components/Escaner.jsx';
import { leerArchivo, planillaVerificacion } from '../doc/excel.js';
import { descargarBlob } from '../doc/pdf.js';
import { formatoFechaHora, nowISO, uid } from '../model/control.js';
import {
  evaluarAsignacion, evaluarEscaneo, mensajeSupervisor, normalizarCodigo, nuevoPalletLista, nuevoTunel, observacionesAuto,
  ordenDeCarga, parsearFilas, parsearTexto, serieDe, validar, LARGO_CODIGO,
} from '../model/verificacion.js';

const TABS = [['hojas', 'Hojas'], ['escanear', 'Escanear'], ['hoja', 'Marcas'], ['validacion', 'Validación'], ['reporte', 'Reporte'], ['carga', 'Carga']];
const fmt = (n) => Number(n || 0).toLocaleString('es-CL');

export default function Verificacion({ id }) {
  const { usuario } = useApp();
  const [v, setV] = useState(null);
  const [tab, setTab] = useState('hojas');
  const [toast, setToast] = useState(null);
  const aviso = useCallback((msg, tipo = 'ok') => setToast({ msg, tipo }), []);
  const cola = useRef(Promise.resolve());

  useEffect(() => {
    repo.getVerificacion(id).then((x) => {
      setV(x);
      if (x && x.pallets.length) setTab('escanear');
    });
  }, [id]);

  // Cada cambio se guarda de inmediato en el dispositivo (sin señal en el túnel no se pierde nada).
  const cambiar = useCallback((fn, accion, detalle) => {
    setV((prev) => {
      const next = fn(structuredClone(prev));
      next.actualizadoEn = nowISO();
      next.actualizadoPor = usuario.nombre;
      if (accion) next.historial = [...next.historial, { id: uid(), fecha: next.actualizadoEn, usuario: usuario.nombre, accion, detalle: detalle || '' }];
      cola.current = cola.current.then(() => repo.putVerificacion(next)).catch((e) => aviso('No se pudo guardar: ' + e.message, 'err'));
      return next;
    });
  }, [usuario, aviso]);

  if (v === null) return <div className="page muted">Cargando…</div>;
  if (!v) return <div className="page"><div className="aviso err">Verificación no encontrada.</div></div>;

  const cerrada = v.estado === 'CERRADA';
  const puedeMarcar = !cerrada && puede(usuario, 'verificarPallets');
  const puedeEditarLista = !cerrada && puede(usuario, 'crearVerificacion');

  return (
    <div className="page verif">
      <div className="ed-head">
        <div>
          <div className="ed-t">VERIFICACIÓN DE TÚNELES</div>
          <div className="ed-sub">{v.fecha} · {v.tuneles.length} túnel(es) · {v.pallets.length} pallets · <span className={'estado ' + (cerrada ? 'st-final' : 'st-proceso')}>{v.estado}</span></div>
        </div>
        <a className="btn" href="#/tuneles">Volver</a>
      </div>
      <nav className="secnav tabs">{TABS.map(([k, l]) => <a key={k} href={`#/verif/${v.id}`} className={tab === k ? 'on' : ''} onClick={(e) => { e.preventDefault(); setTab(k); }}>{l}</a>)}</nav>
      {tab === 'hojas' && <Hojas v={v} cambiar={cambiar} editable={puedeEditarLista} aviso={aviso} irA={setTab} />}
      {tab === 'escanear' && <Escanear v={v} cambiar={cambiar} editable={puedeMarcar} usuario={usuario} aviso={aviso} />}
      {tab === 'hoja' && <Marcas v={v} cambiar={cambiar} editable={puedeMarcar} editarLista={puedeEditarLista} usuario={usuario} />}
      {tab === 'validacion' && <Validacion v={v} />}
      {tab === 'reporte' && <Reporte v={v} cambiar={cambiar} editable={puedeEditarLista} aviso={aviso} />}
      {tab === 'carga' && <Carga v={v} cambiar={cambiar} aviso={aviso} />}
      <Toast msg={toast?.msg} tipo={toast?.tipo} onDone={() => setToast(null)} />
    </div>
  );
}

// ======================= HOJAS: carga de la lista del pedido por túnel =======================
function Hojas({ v, cambiar, editable, aviso, irA }) {
  const [abrir, setAbrir] = useState(v.tuneles.length === 0);
  const val = validar(v);
  return (
    <section className="sec">
      <div className="sec-h"><h2>HOJAS POR TÚNEL</h2>{editable && <button className="btn sm" onClick={() => setAbrir(true)}>+ Agregar hoja</button>}</div>
      <div className="grid2">
        <label className="campo"><span>FECHA</span><input type="date" value={v.fecha} disabled={!editable} onChange={(e) => cambiar((x) => { x.fecha = e.target.value; return x; })} /></label>
        <label className="campo"><span>EXPORTADOR</span><input value={v.exportador} disabled={!editable} onChange={(e) => cambiar((x) => { x.exportador = e.target.value; return x; })} /></label>
        <label className="campo"><span>VARIEDAD</span><input value={v.variedad} disabled={!editable} onChange={(e) => cambiar((x) => { x.variedad = e.target.value; return x; })} /></label>
        <label className="campo"><span>MERCADO</span><input value={v.mercado} disabled={!editable} onChange={(e) => cambiar((x) => { x.mercado = e.target.value; return x; })} /></label>
      </div>
      {v.tuneles.length === 0 && <p className="muted vacio">Agregue la hoja de cada túnel: importe el Excel del sistema o pegue los códigos.</p>}
      {v.tuneles.length > 0 && (
        <div className="tabla-wrap">
          <table className="tabla">
            <thead><tr><th>Túnel</th><th>Res. Pedido</th><th>Pallets / cajas</th><th>Total general hoja</th><th>Cuadra</th><th></th></tr></thead>
            <tbody>
              {val.porTunel.map((t) => (
                <tr key={t.id}>
                  <td><b className="tunel-n">{t.numero}</b></td>
                  <td><input className="in-sm" value={t.pedido} disabled={!editable} placeholder="CONFIRMAR" onChange={(e) => cambiar((x) => { x.tuneles.find((y) => y.id === t.id).pedido = e.target.value; return x; }, 'PEDIDO', `Túnel ${t.numero}: pedido ${e.target.value}`)} /></td>
                  <td>{t.pallets} / {fmt(t.cajas)}{t.cajasDesconocidas && <small className="muted"> (cajas sin dato)</small>}</td>
                  <td>{t.totalPallets == null ? <span className="muted">sin dato</span> : `${t.totalPallets} / ${fmt(t.totalCajas)}`}</td>
                  <td>{t.cuadra == null ? '—' : t.cuadra ? <b className="txt-ok">✓</b> : <b className="mal">NO</b>}</td>
                  <td>{editable && <button className="btn sm danger" onClick={() => { if (confirm(`¿Quitar la hoja del túnel ${t.numero} y sus ${t.pallets} pallets?`)) cambiar((x) => { x.tuneles = x.tuneles.filter((y) => y.id !== t.id); x.pallets = x.pallets.filter((p) => p.tunel !== t.numero); return x; }, 'HOJA QUITADA', `Túnel ${t.numero}`); }}>Quitar</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {v.tuneles.length > 0 && <button className="btn primary big full" onClick={() => irA('escanear')}>IR A ESCANEAR →</button>}
      {abrir && <AgregarHoja v={v} onClose={() => setAbrir(false)} cambiar={cambiar} aviso={aviso} />}
    </section>
  );
}

function AgregarHoja({ v, onClose, cambiar, aviso }) {
  const sig = String((Math.max(0, ...v.tuneles.map((t) => Number(t.numero) || 0)) + 1));
  const [fuente, setFuente] = useState('archivo');
  const [numero, setNumero] = useState(sig);
  const [pedido, setPedido] = useState('');
  const [totP, setTotP] = useState('');
  const [totC, setTotC] = useState('');
  const [txt, setTxt] = useState('');
  const [def, setDef] = useState({ inspeccion: '', etiqueta: '', envase: '', cajas: '' });
  const [prev, setPrev] = useState(null); // { meta, grupos: [{numero, pedido, filas, totalHoja}] }
  const [err, setErr] = useState('');

  const leer = async (file) => {
    setErr(''); setPrev(null);
    try {
      const hojas = await leerArchivo(file);
      const grupos = [];
      let meta = {};
      for (const h of hojas) {
        let r;
        try { r = parsearFilas(h.filas); } catch { continue; }
        meta = { ...r.meta, ...Object.fromEntries(Object.entries(meta).filter(([, x]) => x)) };
        const conTunel = r.filas.some((f) => f.tunel);
        if (r.ignoradas.length) setErr(`Se ignoraron ${r.ignoradas.length} fila(s) cuyo "Pallet" no parece un código (ej. fila ${r.ignoradas[0].fila}: "${r.ignoradas[0].valor}"). Revise el archivo.`);
        if (conTunel) {
          const porT = new Map();
          r.filas.forEach((f) => { const k = String(f.tunel).replace(/\D/g, '') || '?'; porT.set(k, [...(porT.get(k) || []), f]); });
          for (const [k, fs] of porT) grupos.push({ numero: k, pedido: fs.find((f) => f.pedido)?.pedido || '', filas: fs, totalHoja: null });
        } else grupos.push({ numero: null, pedido: r.meta.pedido, filas: r.filas, totalHoja: r.totalHoja });
      }
      if (!grupos.length) throw new Error('No se encontraron filas con columna "Pallet".');
      if (grupos.length === 1 && grupos[0].numero == null) {
        setPedido(grupos[0].pedido || '');
        if (grupos[0].totalHoja) { setTotP(String(grupos[0].totalHoja.pallets)); setTotC(String(grupos[0].totalHoja.cajas)); }
      }
      setPrev({ meta, grupos, archivo: file.name });
    } catch (e) { setErr(e.message); }
  };

  const agregar = () => {
    const grupos = fuente === 'archivo' ? prev.grupos.map((g) => ({ ...g, numero: g.numero ?? numero, pedido: g.numero == null ? pedido : g.pedido }))
      : [{ numero, pedido, filas: parsearTexto(txt).map((c) => ({ codigo: c, ...def })), totalHoja: null }];
    // Detección de hoja repetida o túnel ya cargado (lección del turno 03-12).
    for (const g of grupos) {
      const cods = g.filas.map((f) => f.codigo).sort().join(',');
      const igual = v.tuneles.find((t) => v.pallets.filter((p) => p.tunel === t.numero).map((p) => p.codigo).sort().join(',') === cods);
      if (igual) { setErr(`La hoja del túnel ${g.numero} es IGUAL a la ya cargada del túnel ${igual.numero}. ¿Foto/archivo repetido? Falta la hoja correcta.`); return; }
      if (v.tuneles.some((t) => t.numero === String(g.numero))) { setErr(`Ya existe una hoja para el túnel ${g.numero}. Quítela primero si quiere reemplazarla.`); return; }
    }
    cambiar((x) => {
      for (const g of grupos) {
        const tp = fuente === 'archivo' && g.totalHoja == null && grupos.length === 1 ? null : g.totalHoja;
        x.tuneles.push(nuevoTunel(g.numero, g.pedido,
          grupos.length === 1 && totP !== '' ? Number(totP) : tp?.pallets ?? null,
          grupos.length === 1 && totC !== '' ? Number(totC) : tp?.cajas ?? null));
        g.filas.forEach((f) => x.pallets.push(nuevoPalletLista({ ...f, cajas: f.cajas === '' ? null : f.cajas, tunel: g.numero })));
      }
      if (fuente === 'archivo') {
        if (!x.exportador && prev.meta.exportador) x.exportador = prev.meta.exportador;
        if (!x.mercado && prev.meta.mercado) x.mercado = prev.meta.mercado;
        const varx = grupos[0].filas.find((f) => f.variedad)?.variedad;
        if (!x.variedad && varx) x.variedad = varx;
      }
      return x;
    }, 'HOJA AGREGADA', grupos.map((g) => `Túnel ${g.numero} (pedido ${g.pedido || '?'}): ${g.filas.length} pallets`).join(' · '));
    aviso(`${grupos.reduce((s, g) => s + g.filas.length, 0)} pallets cargados`);
    onClose();
  };

  const nTxt = parsearTexto(txt);
  const malos = nTxt.filter((c) => c.length !== LARGO_CODIGO);
  return (
    <Modal titulo="AGREGAR HOJA DE TÚNEL" onClose={onClose} ancho="640px">
      <div className="form">
        <div className="etapas">
          <button className={'etapa' + (fuente === 'archivo' ? ' on' : '')} onClick={() => setFuente('archivo')}>Excel / CSV</button>
          <button className={'etapa' + (fuente === 'texto' ? ' on' : '')} onClick={() => setFuente('texto')}>Pegar códigos</button>
        </div>
        {fuente === 'archivo' && (
          <>
            <label>Archivo del reporte (.xlsx o .csv)<input type="file" accept=".xlsx,.csv" onChange={(e) => e.target.files[0] && leer(e.target.files[0])} /></label>
            <p className="muted sm">Se lee la tabla con columna “Pallet”, el recuadro Exportador / Res. Pedido y el “Total general”. Si el archivo trae columna “Túnel”, se cargan todos los túneles de una vez.</p>
          </>
        )}
        {(fuente === 'texto' || (prev && prev.grupos.length === 1 && prev.grupos[0].numero == null)) && (
          <div className="grid2">
            <label>N° Túnel<input inputMode="numeric" value={numero} onChange={(e) => setNumero(e.target.value.replace(/\D/g, ''))} /></label>
            <label>Res. Pedido<input value={pedido} onChange={(e) => setPedido(e.target.value)} placeholder="Si no se lee: dejar vacío" /></label>
            <label>Total general: pallets<input inputMode="numeric" value={totP} onChange={(e) => setTotP(e.target.value.replace(/\D/g, ''))} placeholder="de la hoja" /></label>
            <label>Total general: cajas<input inputMode="numeric" value={totC} onChange={(e) => setTotC(e.target.value.replace(/\D/g, ''))} placeholder="de la hoja" /></label>
          </div>
        )}
        {fuente === 'texto' && (
          <>
            <label>Códigos de pallet (uno por línea)<textarea rows={7} value={txt} onChange={(e) => setTxt(e.target.value)} placeholder={'20261001006329\n20261001006332'} /></label>
            <p className="muted sm">Datos comunes de estos pallets (opcional; se pueden corregir por pallet después):</p>
            <div className="grid2">
              <label>N° Inspección<input value={def.inspeccion} onChange={(e) => setDef({ ...def, inspeccion: e.target.value })} /></label>
              <label>Etiqueta<input value={def.etiqueta} onChange={(e) => setDef({ ...def, etiqueta: e.target.value })} /></label>
              <label>Envase<input value={def.envase} onChange={(e) => setDef({ ...def, envase: e.target.value })} /></label>
              <label>Cajas por pallet<input inputMode="numeric" value={def.cajas} onChange={(e) => setDef({ ...def, cajas: e.target.value.replace(/\D/g, '') })} placeholder="ej. 120" /></label>
            </div>
            {nTxt.length > 0 && <p className="sm">{nTxt.length} código(s){malos.length > 0 && <b className="mal"> · {malos.length} sin 14 dígitos: {malos.slice(0, 4).join(', ')}</b>}</p>}
          </>
        )}
        {prev && (
          <div className="aviso ok">
            <b>{prev.archivo}</b>: {prev.grupos.map((g) => `${g.numero ? 'Túnel ' + g.numero + ': ' : ''}${g.filas.length} pallets / ${fmt(g.filas.reduce((s, f) => s + (f.cajas || 0), 0))} cajas`).join(' · ')}
            {prev.meta.exportador && <div className="sm">Exportador: {prev.meta.exportador}</div>}
            {prev.grupos.some((g) => g.totalHoja) && <div className="sm">Total general leído: {prev.grupos.filter((g) => g.totalHoja).map((g) => `${g.totalHoja.pallets} / ${fmt(g.totalHoja.cajas)}`).join(' · ')}</div>}
          </div>
        )}
        {err && <div className="aviso err">{err}</div>}
        <button className="btn primary big" disabled={fuente === 'archivo' ? !prev : !nTxt.length || !numero} onClick={agregar}>Agregar a la verificación</button>
      </div>
    </Modal>
  );
}

// ======================= ESCANEAR =======================
const COLOR = { OK: 'ok', YA: 'ya', OTRO_TUNEL: 'warn', NO_EN_LISTA: 'err', DUPLICADO: 'err', INVALIDO: 'err' };

function Escanear({ v, cambiar, editable, usuario, aviso }) {
  const [tunel, setTunel] = useState(v.tuneles[0]?.numero || '');
  const [modo, setModo] = useState('negro');
  const [camara, setCamara] = useState(false);
  const [manual, setManual] = useState('');
  const [res, setRes] = useState(null);
  const vRef = useRef(v); vRef.current = v;
  const ctx = useRef({ tunel, modo }); ctx.current = { tunel, modo };

  const procesar = useCallback((texto) => {
    const vv = vRef.current;
    const { tunel: tn, modo: md } = ctx.current;
    const codigo = normalizarCodigo(texto, vv.pallets.map((p) => p.codigo));
    let r = md === 'azul' ? evaluarAsignacion(vv, codigo) : evaluarEscaneo(vv, codigo, tn);
    const ahora = nowISO();
    if (r.tipo === 'OK') {
      const p = r.pallet;
      const ya = md === 'azul' ? p.azul : p.negro;
      if (ya) r = { ...r, tipo: 'YA', msg: `${md === 'azul' ? `Ya asignado al túnel ${p.tunel}` : 'Ya confirmado en túnel'} · ${ya.usuario} · ${formatoFechaHora(ya.fechaHora)}` };
    }
    if (r.tipo !== 'OK' && r.tipo !== 'YA') navigator.vibrate?.([120, 80, 120]); else navigator.vibrate?.(40);
    setRes({ ...r, codigo, t: ahora });
    if (!editable) return;
    cambiar((x) => {
      x.escaneos.push({ id: uid(), codigo, tunel: tn, modo: md, resultado: r.tipo, fecha: ahora, usuario: usuario.nombre });
      if (r.tipo === 'OK') {
        const p = x.pallets.find((y) => y.id === r.pallet.id);
        const marca = { fechaHora: ahora, usuario: usuario.nombre, via: 'escaneo' };
        if (md === 'azul') p.azul = marca;
        else { p.negro = marca; if (!p.azul) p.azul = marca; }
      }
      return x;
    });
  }, [cambiar, editable, usuario]);

  if (!v.tuneles.length) return <section className="sec"><p className="muted vacio">Primero agregue las hojas de los túneles.</p></section>;
  const ps = v.pallets.filter((p) => p.tunel === tunel);
  const nA = ps.filter((p) => p.azul).length, nN = ps.filter((p) => p.negro).length;
  const faltan = ps.filter((p) => !(modo === 'azul' ? p.azul : p.negro));
  const t = v.tuneles.find((x) => x.numero === tunel);

  return (
    <section className="sec">
      {modo === 'azul' && <div className="aviso">1ª revisión: escanee cada pallet que sale de la bodega. La app indica el túnel/columna al que va (número para el esquinero).</div>}
      <div className="tunel-chips">
        {v.tuneles.map((x) => <button key={x.id} className={'tog' + (x.numero === tunel ? ' on' : '')} onClick={() => { setTunel(x.numero); setRes(null); }}>Túnel {x.numero}</button>)}
      </div>
      <div className="sm muted">Pedido {t?.pedido || 'CONFIRMAR'} · {ps.length} pallets</div>
      <div className="etapas dos">
        <button className={'etapa azul' + (modo === 'azul' ? ' on' : '')} onClick={() => { setModo('azul'); setRes(null); }}>● AZUL · ASIGNAR<small>1ª revisión · {v.pallets.filter((p) => p.azul).length}/{v.pallets.length}</small></button>
        <button className={'etapa negro' + (modo === 'negro' ? ' on' : '')} onClick={() => { setModo('negro'); setRes(null); }}>● NEGRO · CONFIRMAR<small>2ª revisión T{tunel} · {nN}/{ps.length}</small></button>
      </div>
      <div className="barra"><div style={{ width: `${modo === 'azul' ? (v.pallets.length ? (v.pallets.filter((p) => p.azul).length / v.pallets.length) * 100 : 0) : ps.length ? (nN / ps.length) * 100 : 0}%` }} /></div>

      {editable && !camara && <button className="btn primary big full" onClick={() => setCamara(true)}>📷 ESCANEAR CON CÁMARA</button>}
      <Escaner activo={camara} onLeer={procesar} onCerrar={() => setCamara(false)} />
      {editable && (
        <form className="add-pal" onSubmit={(e) => { e.preventDefault(); if (manual.trim()) { procesar(manual); setManual(''); } }}>
          <input value={manual} onChange={(e) => setManual(e.target.value)} inputMode="numeric" placeholder="o escriba el código (14 dígitos)" aria-label="Código manual" />
          <button className="btn">Verificar</button>
        </form>
      )}

      {res && (
        <div className={'resultado ' + COLOR[res.tipo]} role="status">
          <div className="res-cod">{res.codigo || '—'}</div>
          {res.asignar && <div className="res-tunel"><small>TÚNEL</small>{res.asignar}</div>}
          <div className="res-t">{{ OK: modo === 'azul' ? '● AZUL · ASIGNADO' : '✔ CONFIRMADO EN TÚNEL (NEGRO)', YA: modo === 'azul' ? 'YA ASIGNADO' : 'YA CONFIRMADO', OTRO_TUNEL: '⚠ OTRO TÚNEL', NO_EN_LISTA: '✖ NO ESTÁ EN EL PEDIDO', DUPLICADO: '✖ DUPLICADO', INVALIDO: '✖ CÓDIGO INVÁLIDO' }[res.tipo]}</div>
          <div className="res-m">{res.msg}</div>
          {res.pallet && <div className="sm">Insp. {res.pallet.inspeccion || '—'} · {res.pallet.etiqueta || '—'} · {res.pallet.cajas ?? '—'} cajas</div>}
        </div>
      )}

      <h3>Túnel {tunel}: faltan {modo === 'azul' ? 'por asignar (azul)' : 'por confirmar (negro)'} ({faltan.length})</h3>
      {faltan.length === 0 ? <p className="txt-ok">✓ Todos los pallets del túnel {tunel} marcados {modo.toUpperCase()}.</p> : (
        <ul className="faltan">
          {faltan.map((p) => (
            <li key={p.id}>
              <span className="cod">{p.codigo.slice(0, 8)}<b>{p.codigo.slice(8)}</b></span>
              {p.duda && <b className="mal">?</b>}
              {editable && <button className="btn sm" onClick={() => { if (confirm(`Marcar ${p.codigo} como ${modo.toUpperCase()} sin escanear (verificación visual)?`)) cambiar((x) => { const q = x.pallets.find((y) => y.id === p.id); const m = { fechaHora: nowISO(), usuario: usuario.nombre, via: 'manual' }; if (modo === 'azul') q.azul = m; else { q.negro = m; if (!q.azul) q.azul = m; } return x; }, 'MARCA MANUAL', `${p.codigo} ${modo}`); }}>Marcar</button>}
            </li>
          ))}
        </ul>
      )}
      {!editable && <p className="muted">Solo lectura.</p>}
    </section>
  );
}

// ======================= MARCAS (la hoja con sus puntos) =======================
function Marcas({ v, cambiar, editable, editarLista, usuario }) {
  const [sel, setSel] = useState(null);
  const auto = useMemo(() => observacionesAuto(v), [v]);
  const toggle = (p, k) => cambiar((x) => {
    const q = x.pallets.find((y) => y.id === p.id);
    if (k === 'duda') q.duda = !q.duda;
    else q[k] = q[k] ? null : { fechaHora: nowISO(), usuario: usuario.nombre, via: 'manual' };
    return x;
  }, 'MARCA', `${p.codigo}: ${k} ${k === 'duda' ? (p.duda ? 'quitada' : '?') : p[k] ? 'quitada' : 'puesta'}`);

  return (
    <>
      {v.tuneles.map((t) => {
        const ps = v.pallets.filter((p) => p.tunel === t.numero);
        let lastInsp = null, lastEtq = null;
        return (
          <section className="sec" key={t.id}>
            <div className="sec-h"><h2>TÚNEL <span className="circ">{t.numero}</span> · PEDIDO {t.pedido || 'CONFIRMAR'}</h2><span className="sm">{ps.length} / {fmt(ps.reduce((s, p) => s + (p.cajas || 0), 0))}</span></div>
            <div className="tabla-wrap">
              <table className="tabla hojapapel">
                <thead><tr><th>Insp.</th><th className="col-etq">Etiqueta</th><th>Pallet</th><th title="1ª verificación">Az</th><th title="En túnel">Ng</th><th>?</th><th className="col-cj">Cajas</th></tr></thead>
                <tbody>
                  {ps.map((p) => {
                    const insp = p.inspeccion !== lastInsp ? p.inspeccion : ''; lastInsp = p.inspeccion;
                    const etq = p.etiqueta !== lastEtq ? p.etiqueta : ''; lastEtq = p.etiqueta;
                    const marcada = (auto.get(p.id) || []).some((o) => !o.startsWith('Sin ')) || p.obs;
                    return (
                      <tr key={p.id} className={marcada ? 'obs' : ''}>
                        <td>{insp}</td><td className="sm col-etq">{etq}</td>
                        <td><button className="link-cod" onClick={() => setSel(p.id)}>{p.codigo.slice(0, 8)}<b>{p.codigo.slice(8)}</b></button>{etq && p.etiqueta !== ps[0]?.etiqueta && <small className="obs-t col-etq-m">{p.etiqueta}</small>}{p.obs && <small className="obs-t">{p.obs}{p.resolucion ? ` → ${p.resolucion}` : ''}</small>}</td>
                        <td><button className={'dot azul' + (p.azul ? ' on' : '')} disabled={!editable} onClick={() => toggle(p, 'azul')} aria-label={`azul ${p.codigo}`} /></td>
                        <td><button className={'dot negro' + (p.negro ? ' on' : '')} disabled={!editable} onClick={() => toggle(p, 'negro')} aria-label={`negro ${p.codigo}`} /></td>
                        <td><button className={'q' + (p.duda ? ' on' : '')} disabled={!editable} onClick={() => toggle(p, 'duda')} aria-label={`duda ${p.codigo}`}>?</button></td>
                        <td className="col-cj">{p.cajas ?? '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot><tr><td colSpan={2}><b>Total general</b> {t.totalPallets != null && <span className="muted sm">(hoja: {t.totalPallets} / {fmt(t.totalCajas)})</span>}</td><td colSpan={4}></td><td className="col-cj"><b>{fmt(ps.reduce((s, p) => s + (p.cajas || 0), 0))}</b></td></tr></tfoot>
              </table>
            </div>
          </section>
        );
      })}
      {sel && <DetallePallet v={v} pid={sel} cambiar={cambiar} editable={editable} editarLista={editarLista} onClose={() => setSel(null)} />}
    </>
  );
}

function DetallePallet({ v, pid, cambiar, editable, editarLista, onClose }) {
  const p = v.pallets.find((x) => x.id === pid);
  const [f, setF] = useState({ obs: p.obs, resolucion: p.resolucion, inspeccion: p.inspeccion, etiqueta: p.etiqueta, cajas: p.cajas ?? '' });
  const escaneos = v.escaneos.filter((e) => e.codigo === p.codigo);
  const guardar = () => {
    cambiar((x) => {
      const q = x.pallets.find((y) => y.id === pid);
      q.obs = f.obs.trim(); q.resolucion = f.resolucion.trim();
      if (editarLista) { q.inspeccion = f.inspeccion.trim(); q.etiqueta = f.etiqueta.trim(); q.cajas = f.cajas === '' ? null : Number(f.cajas); }
      return x;
    }, 'PALLET EDITADO', `${p.codigo}: insp ${f.inspeccion} · etiqueta ${f.etiqueta} · obs "${f.obs}" · resolución "${f.resolucion}"`);
    onClose();
  };
  return (
    <Modal titulo={`PALLET ${p.codigo}`} onClose={onClose}>
      <div className="form">
        <div className="sm">Túnel {p.tunel} · Serie {serieDe(p.codigo)} · Azul: {p.azul ? `${p.azul.usuario} ${formatoFechaHora(p.azul.fechaHora)} (${p.azul.via})` : 'no'} · Negro: {p.negro ? `${p.negro.usuario} ${formatoFechaHora(p.negro.fechaHora)} (${p.negro.via})` : 'no'}</div>
        <div className="grid2">
          <label>N° Inspección<input value={f.inspeccion} disabled={!editarLista} onChange={(e) => setF({ ...f, inspeccion: e.target.value })} /></label>
          <label>Etiqueta<input value={f.etiqueta} disabled={!editarLista} onChange={(e) => setF({ ...f, etiqueta: e.target.value })} /></label>
          <label>Cajas<input inputMode="numeric" value={f.cajas} disabled={!editarLista} onChange={(e) => setF({ ...f, cajas: e.target.value.replace(/\D/g, '') })} /></label>
        </div>
        <label>Observación<textarea rows={2} value={f.obs} disabled={!editable} onChange={(e) => setF({ ...f, obs: e.target.value })} placeholder="Ej: etiqueta distinta, revisar…" /></label>
        <label>Resolución (cuando se confirme)<input value={f.resolucion} disabled={!editable} onChange={(e) => setF({ ...f, resolucion: e.target.value })} placeholder="Ej: confirmado en túnel / va con GARCES" /></label>
        {escaneos.length > 0 && <div className="sm muted">Escaneos: {escaneos.map((e) => `${formatoFechaHora(e.fecha)} T${e.tunel} ${e.resultado}`).join(' · ')}</div>}
        {editable && <button className="btn primary" onClick={guardar}>Guardar</button>}
      </div>
    </Modal>
  );
}

// ======================= VALIDACIÓN =======================
function Validacion({ v }) {
  const val = validar(v);
  const hallazgos = v.escaneos.filter((e) => ['NO_EN_LISTA', 'OTRO_TUNEL', 'DUPLICADO'].includes(e.resultado));
  const Lista = ({ titulo, items, tipo = 'warn', render }) => items.length ? (
    <div className={'aviso ' + tipo}><b>{titulo} ({items.length})</b><ul>{items.map((x, i) => <li key={i}>{render(x)}</li>)}</ul></div>
  ) : null;
  return (
    <section className="sec">
      <div className="sec-h"><h2>VALIDACIÓN</h2></div>
      <div className="tabla-wrap">
        <table className="tabla">
          <thead><tr><th>Túnel</th><th>Pedido</th><th>Pallets / cajas</th><th>Hoja</th><th>Cuadra</th><th>Azul</th><th>Negro</th></tr></thead>
          <tbody>
            {val.porTunel.map((t) => <tr key={t.id}><td>{t.numero}</td><td>{t.pedido || <b className="mal">CONFIRMAR</b>}</td><td>{t.pallets} / {fmt(t.cajas)}</td><td>{t.totalPallets == null ? '—' : `${t.totalPallets} / ${fmt(t.totalCajas)}`}</td><td>{t.cuadra == null ? '—' : t.cuadra ? '✓' : <b className="mal">NO</b>}</td><td>{t.azul}/{t.pallets}</td><td>{t.negro}/{t.pallets}</td></tr>)}
            <tr><td><b>Total</b></td><td></td><td><b>{val.total.pallets} / {fmt(val.total.cajas)}</b></td><td colSpan={4}></td></tr>
          </tbody>
        </table>
      </div>
      {val.duplicados.length === 0 && <div className="aviso ok">Sin duplicados entre túneles ni dentro de un túnel.</div>}
      <Lista titulo="DUPLICADOS" tipo="err" items={val.duplicados} render={(c) => c} />
      <Lista titulo="Códigos sin 14 dígitos" tipo="err" items={val.largoMalo} render={(p) => `${p.codigo} (T${p.tunel})`} />
      <Lista titulo="Túneles sin N° de pedido" tipo="err" items={val.sinPedido} render={(t) => `Túnel ${t.numero}`} />
      {val.pedidos.length > 1 && <div className="aviso warn"><b>Pedidos distintos entre túneles:</b> {val.porTunel.map((t) => `T${t.numero}: ${t.pedido || '?'}`).join(' · ')}. Confirmar orden de carga.</div>}
      <Lista titulo='Marcados "?"' items={val.dudas} render={(p) => `${p.codigo} (T${p.tunel})${p.resolucion ? ' → ' + p.resolucion : ''}`} />
      {val.porTunel.map((t) => <Lista key={'e' + t.id} titulo={`Túnel ${t.numero}: etiqueta distinta a ${t.etqMayor}`} items={t.etiquetaDistinta} render={(p) => `${p.codigo} · ${p.etiqueta}${p.resolucion ? ' → ' + p.resolucion : ''}`} />)}
      {val.porTunel.map((t) => <Lista key={'s' + t.id} titulo={`Túnel ${t.numero}: serie distinta a ${t.serieMayor} (revisar, no es error)`} tipo="" items={t.serieDistinta} render={(p) => `${p.codigo}${p.resolucion ? ' → ' + p.resolucion : ''}`} />)}
      <Lista titulo="Sin 1ª verificación (azul)" items={val.sinAzul} render={(p) => `${p.codigo} (T${p.tunel})`} />
      <Lista titulo="Sin confirmar en túnel (negro)" items={val.sinNegro} render={(p) => `${p.codigo} (T${p.tunel})`} />
      <Lista titulo="Hallazgos al escanear (pallets fuera de lista / otro túnel)" tipo="err" items={hallazgos} render={(e) => `${e.codigo} · ${e.resultado} · escaneado en T${e.tunel} · ${formatoFechaHora(e.fecha)}`} />
      <h3>Lista de revisión antes de cargar ({val.pendientes.length})</h3>
      {val.pendientes.length === 0 ? <p className="txt-ok">✓ Nada pendiente.</p> : (
        <ol className="sm">{val.pendientes.map((p) => <li key={p.id}><b>{p.codigo}</b> T{p.tunel} · {[!p.negro && 'sin negro', p.duda && '"?"', p.obs && !p.resolucion && p.obs].filter(Boolean).join(' · ')}</li>)}</ol>
      )}
    </section>
  );
}

// ======================= REPORTE =======================
function Reporte({ v, cambiar, editable, aviso }) {
  const [txt, setTxt] = useState(() => mensajeSupervisor(v));
  const [busy, setBusy] = useState(false);
  const val = validar(v);
  const nombre = `Verificacion_tuneles_${v.fecha}.xlsx`;
  const excel = async () => { setBusy(true); try { descargarBlob(await planillaVerificacion(v), nombre); } catch (e) { aviso('Error Excel: ' + e.message, 'err'); } finally { setBusy(false); } };
  const compartirExcel = async () => {
    try {
      const f = new File([await planillaVerificacion(v)], nombre, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      if (!navigator.canShare?.({ files: [f] })) { aviso('Este equipo no permite compartir archivos; use Descargar.', 'warn'); return; }
      await navigator.share({ files: [f], text: txt });
    } catch (e) { if (e?.name !== 'AbortError') aviso('No se pudo compartir: ' + e.message, 'err'); }
  };
  const copiar = async () => { try { await navigator.clipboard.writeText(txt); aviso('Mensaje copiado'); } catch { aviso('No se pudo copiar; seleccione el texto manualmente.', 'warn'); } };
  return (
    <section className="sec">
      <div className="sec-h"><h2>REPORTE AL SUPERVISOR</h2></div>
      {val.pendientes.length > 0 && <div className="aviso warn">Hay {val.pendientes.length} pallet(s) pendientes. El mensaje lo indica; revise antes de enviar.</div>}
      <textarea className="msg" rows={14} value={txt} onChange={(e) => setTxt(e.target.value)} aria-label="Mensaje para el supervisor" />
      <div className="row-btns">
        <button className="btn" onClick={() => setTxt(mensajeSupervisor(v))}>Regenerar</button>
        <button className="btn" onClick={copiar}>Copiar</button>
        <a className="btn primary" href={'https://wa.me/?text=' + encodeURIComponent(txt)} target="_blank" rel="noopener">WhatsApp</a>
      </div>
      <h3>Planilla Excel</h3>
      <div className="row-btns">
        <button className="btn" onClick={excel} disabled={busy}>{busy ? 'Generando…' : 'Descargar Excel'}</button>
        <button className="btn" onClick={compartirExcel}>Compartir Excel + mensaje</button>
      </div>
      {editable && (
        <div className="row-btns">
          {v.estado !== 'CERRADA'
            ? <button className="btn danger" onClick={() => { if (val.pendientes.length && !confirm(`Quedan ${val.pendientes.length} pendientes. ¿Cerrar igual? Quedará registrado.`)) return; cambiar((x) => { x.estado = 'CERRADA'; return x; }, 'CERRADA', `Pendientes al cierre: ${val.pendientes.length}`); }}>Cerrar verificación</button>
            : <button className="btn" onClick={() => cambiar((x) => { x.estado = 'ABIERTA'; return x; }, 'REABIERTA')}>Reabrir</button>}
        </div>
      )}
      <h3>Historial</h3>
      <ol className="audit sm">{[...v.historial].reverse().slice(0, 40).map((h) => <li key={h.id}><b>{h.accion}</b> · {formatoFechaHora(h.fecha)} · {h.usuario}<div className="muted">{h.detalle}</div></li>)}</ol>
    </section>
  );
}

// ======================= ORDEN DE CARGA =======================
function Carga({ v, cambiar, aviso }) {
  const [orden, setOrden] = useState(() => v.ordenCarga?.tuneles || v.tuneles.map((t) => t.numero));
  const { lista, retenidos } = ordenDeCarga(v, orden);
  const mover = (i, d) => { const o = [...orden]; [o[i], o[i + d]] = [o[i + d], o[i]]; setOrden(o); };
  const ped = Object.fromEntries(v.tuneles.map((t) => [t.numero, t.pedido]));
  const texto = [`Orden de carga · ${v.fecha} · ${orden.map((n) => `T${n} (${ped[n] || '?'})`).join(' → ')}`, ...lista.map((p) => `${p.pos}. ${p.codigo} · T${p.tunel}`),
    ...(retenidos.length ? ['RETENIDOS (no cargar hasta confirmar):', ...retenidos.map((p) => `- ${p.codigo} · T${p.tunel}`)] : [])].join('\n');
  return (
    <section className="sec">
      <div className="sec-h"><h2>ORDEN DE CARGA AL CAMIÓN</h2></div>
      <p className="muted sm">Ordene los túneles según lo que indicó el supervisor. Los pallets pendientes quedan retenidos al final y no se incluyen.</p>
      <ol className="orden">
        {orden.map((n, i) => (
          <li key={n}><b>Túnel {n}</b> · Pedido {ped[n] || 'CONFIRMAR'} · {v.pallets.filter((p) => p.tunel === n).length} pallets
            <span><button className="btn sm" disabled={i === 0} onClick={() => mover(i, -1)}>↑</button><button className="btn sm" disabled={i === orden.length - 1} onClick={() => mover(i, 1)}>↓</button></span>
          </li>
        ))}
      </ol>
      <button className="btn" onClick={() => { cambiar((x) => { x.ordenCarga = { tuneles: orden, fecha: nowISO() }; return x; }, 'ORDEN DE CARGA', orden.join(' → ')); aviso('Orden guardado'); }}>Guardar orden</button>
      <div className="tabla-wrap">
        <table className="tabla">
          <thead><tr><th>Pos.</th><th>Pallet</th><th>Túnel</th><th>Pedido</th></tr></thead>
          <tbody>{lista.map((p) => <tr key={p.id}><td>{p.pos}</td><td>{p.codigo}</td><td>{p.tunel}</td><td>{ped[p.tunel]}</td></tr>)}</tbody>
        </table>
      </div>
      {retenidos.length > 0 && <div className="aviso warn"><b>Retenidos ({retenidos.length}):</b> {retenidos.map((p) => p.codigo).join(', ')}</div>}
      <div className="row-btns"><button className="btn" onClick={async () => { try { await navigator.clipboard.writeText(texto); aviso('Lista copiada'); } catch { aviso('No se pudo copiar', 'warn'); } }}>Copiar lista</button></div>
    </section>
  );
}
