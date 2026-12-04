// Excel: lectura del reporte del sistema / planilla, y planilla de salida con observaciones en amarillo.
// exceljs se carga bajo demanda para no pesar en el arranque de la app.
import { validar, observacionesAuto } from '../model/verificacion.js';

async function ExcelJS() { return (await import('exceljs')).default; }

const valorCelda = (v) => {
  if (v == null) return '';
  if (typeof v === 'object') {
    if (v.richText) return v.richText.map((t) => t.text).join('');
    if (v.result != null) return v.result;
    if (v.text != null) return v.text;
    if (v instanceof Date) return v.toISOString().slice(0, 10);
  }
  return v;
};

// Devuelve [{ nombre, filas: [[celdas]] }] por cada hoja del libro. Acepta .xlsx y .csv.
export async function leerArchivo(file) {
  if (/\.csv$/i.test(file.name) || file.type === 'text/csv') {
    const txt = await file.text();
    const sep = (txt.split('\n')[0].match(/;/g) || []).length > (txt.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
    return [{ nombre: file.name, filas: txt.split(/\r?\n/).map((l) => l.split(sep).map((c) => c.replace(/^"|"$/g, '').trim())) }];
  }
  if (/\.xls$/i.test(file.name)) throw new Error('Formato .xls antiguo no soportado. Guarde el archivo como .xlsx o .csv.');
  const X = await ExcelJS();
  const wb = new X.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  return wb.worksheets.map((ws) => {
    const filas = [];
    ws.eachRow({ includeEmpty: true }, (row, n) => {
      const arr = [];
      row.eachCell({ includeEmpty: true }, (cell, c) => { arr[c - 1] = valorCelda(cell.value); });
      filas[n - 1] = Array.from(arr, (x) => (x == null ? '' : x));
    });
    return { nombre: ws.name, filas: Array.from(filas, (f) => f || []) };
  });
}

export async function planillaVerificacion(v) {
  const X = await ExcelJS();
  const val = validar(v);
  const auto = observacionesAuto(v, val);
  const wb = new X.Workbook();
  wb.creator = 'VIBRAALTO COLDCHAIN OPERATIONS';
  const ws = wb.addWorksheet('Detalle', { views: [{ state: 'frozen', ySplit: 3 }] });
  ws.addRow([`Verificación de túneles · ${v.fecha} · ${v.variedad} · ${v.mercado} · ${v.exportador}`]).font = { bold: true, size: 13 };
  ws.addRow([]);
  const hdr = ['Túnel', 'Res. Pedido', 'N° Inspección', 'Pallet', 'Envase', 'Etiqueta', 'Cajas', '1ª verif. (azul)', 'En túnel (negro)', 'Observación'];
  const h = ws.addRow(hdr);
  h.eachCell((c) => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B1F3A' } }; c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; });
  const amarillo = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF2A8' } };
  const ped = Object.fromEntries(v.tuneles.map((t) => [t.numero, t.pedido]));
  const orden = [...v.tuneles.map((t) => t.numero)];
  const ps = [...v.pallets].sort((a, b) => orden.indexOf(a.tunel) - orden.indexOf(b.tunel));
  for (const p of ps) {
    const partes = [];
    if (p.obs) partes.push(p.obs + (p.resolucion ? ` → ${p.resolucion}` : ' → PENDIENTE'));
    (auto.get(p.id) || []).forEach((t) => { if (!partes.some((x) => x.includes(t))) partes.push(t); });
    const obs = partes.join(' | ');
    const r = ws.addRow([Number(p.tunel) || p.tunel, ped[p.tunel] || '', p.inspeccion, p.codigo, p.envase, p.etiqueta, p.cajas ?? '', p.azul ? 'Sí' : 'No', p.negro ? 'Sí' : 'No', obs]);
    r.getCell(4).numFmt = '@';
    if (obs) r.eachCell({ includeEmpty: true }, (c) => { c.fill = amarillo; });
  }
  [7, 12, 13, 18, 11, 13, 7, 14, 14, 80].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  ws.autoFilter = { from: 'A3', to: `J${ws.rowCount}` };
  ws.addRow([]);
  ws.addRow(['RESUMEN POR TÚNEL']).font = { bold: true };
  const rh = ws.addRow(['Túnel', 'Res. Pedido', 'Pallets', 'Cajas', 'Total hoja', 'Azul', 'Negro', 'Cuadra']);
  rh.eachCell((c) => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B1F3A' } }; });
  val.porTunel.forEach((t) => ws.addRow([t.numero, t.pedido, t.pallets, t.cajas, t.totalPallets == null ? 'sin dato' : `${t.totalPallets} / ${t.totalCajas ?? '?'}`, t.azul, t.negro, t.cuadra == null ? '—' : t.cuadra ? 'Sí' : 'NO']));
  ws.addRow(['TOTAL', '', val.total.pallets, val.total.cajas]).font = { bold: true };
  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
