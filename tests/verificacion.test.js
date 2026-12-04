import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nuevaVerificacion, nuevoTunel, nuevoPalletLista, evaluarEscaneo, validar, normalizarCodigo, parsearFilas, mensajeSupervisor, ordenDeCarga } from '../src/model/verificacion.js';

// Datos SINTÉTICOS de prueba (no son datos de producción).
const u = { nombre: 'Tester', rol: 'ENCARGADO' };
function base() {
  const v = nuevaVerificacion(u);
  v.tuneles.push(nuevoTunel('1', 'P-100', 3, 360), nuevoTunel('2', 'P-200', 2, 240));
  ['99990001000101', '99990001000102', '99990001000901'].forEach((c, i) => v.pallets.push(nuevoPalletLista({ codigo: c, tunel: '1', inspeccion: 'A1', etiqueta: i === 1 ? 'OTRA' : 'MARCA', cajas: 120 })));
  ['99990001000903', '99990001000904'].forEach((c) => v.pallets.push(nuevoPalletLista({ codigo: c, tunel: '2', inspeccion: 'B1', etiqueta: 'MARCA', cajas: 120 })));
  return v;
}

test('escaneo: OK / otro túnel con pedido distinto / no en lista / inválido', () => {
  const v = base();
  assert.equal(evaluarEscaneo(v, '99990001000101', '1').tipo, 'OK');
  const o = evaluarEscaneo(v, '99990001000903', '1');
  assert.equal(o.tipo, 'OTRO_TUNEL'); assert.match(o.msg, /P-200/);
  assert.equal(evaluarEscaneo(v, '99990001000555', '1').tipo, 'NO_EN_LISTA');
  assert.equal(evaluarEscaneo(v, '123', '1').tipo, 'INVALIDO');
});

test('normalizarCodigo encuentra el código dentro de una lectura con prefijo y no completa dígitos', () => {
  assert.equal(normalizarCodigo('(00)9999000100010255', ['99990001000102']), '99990001000102');
  assert.equal(normalizarCodigo('12345', []), '12345');
});

test('validación: cuadra, etiqueta y serie distinta, duplicados, pendientes', () => {
  const v = base();
  let val = validar(v);
  assert.equal(val.porTunel[0].cuadra, true);
  assert.deepEqual(val.porTunel[0].etiquetaDistinta.map((p) => p.codigo), ['99990001000102']);
  assert.deepEqual(val.porTunel[0].serieDistinta.map((p) => p.codigo), ['99990001000901']);
  assert.equal(val.duplicados.length, 0);
  assert.equal(val.pendientes.length, 5);
  v.pallets.push(nuevoPalletLista({ codigo: '99990001000101', tunel: '2', cajas: 120 }));
  val = validar(v);
  assert.deepEqual(val.duplicados, ['99990001000101']);
  assert.equal(val.porTunel[1].cuadra, false);
});

test('mensaje y orden de carga: pendientes retenidos, no se declara verificado', () => {
  const v = base();
  v.pallets.forEach((p) => { p.azul = p.negro = { fechaHora: 'x', usuario: 'T' }; });
  v.pallets[4].duda = true;
  const m = mensajeSupervisor(v);
  assert.match(m, /Total: 5 pallets \/ 600 cajas/);
  assert.match(m, /Pedidos distintos/);
  const { lista, retenidos } = ordenDeCarga(v, ['2', '1']);
  assert.equal(lista[0].codigo, '99990001000903');
  assert.deepEqual(retenidos.map((p) => p.codigo), ['99990001000904']);
});

test('parsearFilas: reporte tipo tabla dinámica con recuadro, relleno hacia abajo y Total general', () => {
  const filas = [
    ['', 'Exportador', 'EXPORTADORA DEMO'], ['', 'Res.Pedido', 'P-100'], [],
    ['Des.Prog Pallet', 'Resultado Insp', 'Mercado principal', 'Numero Inspección', 'Grupo variedad', 'Envase', 'Etiqueta', 'Pallet', 'Suma de N° Pallets', 'Suma de Cantidad Embalada'],
    ['DEST', 'INSPECCIONADO', 'DEST', 'A1', 'VAR', 'ENV1', 'MARCA', '99990001000101', 1, 120],
    ['', '', '', '', '', '', '', '99990001000102', 1, 120],
    ['', '', '', 'A2', 'VAR', 'ENV1', 'OTRA', '99990001000103', 1, 120],
    ['Total general', '', '', '', '', '', '', '', 3, 360],
  ];
  const r = parsearFilas(filas);
  assert.equal(r.meta.exportador, 'EXPORTADORA DEMO');
  assert.equal(r.meta.pedido, 'P-100');
  assert.equal(r.filas.length, 3);
  assert.equal(r.filas[1].inspeccion, 'A1');
  assert.equal(r.filas[1].etiqueta, 'MARCA');
  assert.equal(r.filas[2].etiqueta, 'OTRA');
  assert.deepEqual(r.totalHoja, { pallets: 3, cajas: 360 });
});

test('2866 y 2866-2 se consideran el mismo pedido base', async () => {
  const { validar, nuevaVerificacion, nuevoTunel } = await import('../src/model/verificacion.js');
  const v = nuevaVerificacion({ nombre: 'T' });
  v.tuneles.push(nuevoTunel('1', '100'), nuevoTunel('2', '100-2'));
  assert.equal(validar(v).pedidos.length, 1);
  v.tuneles.push(nuevoTunel('3', '200'));
  assert.equal(validar(v).pedidos.length, 2);
});

test('1ª revisión (azul): indica el túnel al que va el pallet sin elegirlo antes', async () => {
  const { evaluarAsignacion } = await import('../src/model/verificacion.js');
  const v = base();
  const r = evaluarAsignacion(v, '99990001000903');
  assert.equal(r.tipo, 'OK'); assert.equal(r.asignar, '2'); assert.match(r.msg, /P-200/);
  assert.equal(evaluarAsignacion(v, '99990001000555').tipo, 'NO_EN_LISTA');
});
