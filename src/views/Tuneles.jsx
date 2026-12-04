import { useEffect, useState } from 'react';
import { useApp, ir } from '../App.jsx';
import { repo } from '../data/store.js';
import { puede } from '../auth/permissions.js';
import { nuevaVerificacion, validar } from '../model/verificacion.js';
import { formatoFecha, formatoFechaHora } from '../model/control.js';

export default function Tuneles() {
  const { usuario } = useApp();
  const [lista, setLista] = useState(null);
  useEffect(() => { repo.listVerificaciones().then((l) => setLista(l.sort((a, b) => b.actualizadoEn.localeCompare(a.actualizadoEn)))); }, []);

  const crear = async () => {
    const v = nuevaVerificacion(usuario);
    await repo.putVerificacion(v);
    ir('verif', v.id);
  };

  return (
    <div className="page">
      <section className="hero">
        <div>
          <h1>VERIFICACIÓN DE TÚNELES</h1>
          <p>Lista del pedido por túnel · escaneo de pallets · reporte al supervisor</p>
        </div>
        {puede(usuario, 'crearVerificacion') && <button className="btn primary big" onClick={crear}>+ NUEVA VERIFICACIÓN</button>}
      </section>
      <h2 className="sec-t">Verificaciones</h2>
      {lista === null ? <p className="muted">Cargando…</p> : lista.length === 0 ? <p className="muted vacio">Aún no hay verificaciones.</p> : (
        <div className="cards">
          {lista.map((v) => {
            const val = validar(v);
            return (
              <a key={v.id} className="card" href={`#/verif/${v.id}`}>
                <div className="card-h"><b>{formatoFecha(v.fecha)} · {v.tuneles.length} túnel(es)</b><span className={'estado ' + (v.estado === 'CERRADA' ? 'st-final' : 'st-proceso')}>{v.estado}</span></div>
                <div className="card-b"><span>{v.exportador || '—'}</span><span>{v.variedad || '—'}</span><span>{v.mercado || '—'}</span></div>
                <div className="card-p">
                  <span><b>{val.total.pallets}</b> pallets / {val.total.cajas.toLocaleString('es-CL')} cajas</span>
                  <span>Negro {val.total.pallets - val.sinNegro.length}/{val.total.pallets}</span>
                  <span>Pedidos {val.pedidos.join(', ') || '—'}</span>
                </div>
                <div className="card-f">Modificado {formatoFechaHora(v.actualizadoEn)} · {v.actualizadoPor}</div>
              </a>
            );
          })}
        </div>
      )}
    </div>
  );
}
