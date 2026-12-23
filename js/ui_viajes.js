// Lista de viajes con filtros, corrección y exportación (administrador)
import { api } from './api.js';
import { esc, colones, num, fechaCorta, badge, ESTADOS, toast, cargando, error, formulario, confirmar, traerFoto, verFoto, opciones, hoy, horaBonita, toneladas } from './util.js';
import { aToneladas, leerHora } from './boleta.js';
import { datosAdmin } from './datos.js';
import { barraFiltros, filtroInicial, limpio } from './filtros.js';
import { descargarExcel } from './xlsx.js';

export async function editarViaje(v, d, alListo) {
  const choferes = d.usuarios.filter(u => u.activo || u.id === v.chofer_id);
  const prom = formulario(v.id ? 'Viaje' + (v.guia ? ' · boleta ' + v.guia : '') : 'Nuevo viaje', [
    { k: 'fecha', label: 'Fecha', tipo: 'date', req: true, medio: true },
    { k: 'estado', label: 'Estado', tipo: 'select', vacio: false, opciones: Object.entries(ESTADOS), medio: true },
    { k: 'camion_id', label: 'Camión', tipo: 'select', opciones: opciones(d.camiones), req: true, medio: true },
    { k: 'chofer_id', label: 'Chofer', tipo: 'select', opciones: opciones(choferes), medio: true },
    { k: 'ruta_id', label: 'Cliente y ruta', tipo: 'select', opciones: d.rutas.map(r2 => [r2.id, `${r2.origen} → ${r2.cliente} · ${num(r2.km)} km`]), req: true },
    { k: 'material_id', label: 'Material', tipo: 'select', opciones: opciones(d.materiales), medio: true },
    { k: 'guia', label: 'No. de boleta', medio: true },
    { k: 'folio', label: 'Folio', medio: true },
    { k: 'num_viaje', label: 'No. de viaje', medio: true },
    { k: 'hora', label: 'Hora en que botó', medio: true, ph: 'Ej.: 9:20 a. m.' },
    { k: 'km', label: 'Km', tipo: 'number', medio: true, ayuda: 'Vacío = los de la ruta' },
    { k: 'toneladas', label: 'Peso neto (t)', medio: true, ayuda: 'En kilos o toneladas' },
    { k: 'tarifa', label: 'Tarifa ₡', tipo: 'number', medio: true, ayuda: 'Vacío = la de la ruta' },
    { k: 'factura', label: 'N.º de factura', medio: true },
    { k: 'nota', label: 'Nota', tipo: 'textarea' },
  ], { estado: 'aprobado', fecha: hoy(), ...v, hora: horaBonita(v.hora), toneladas: toneladas(v.toneladas) }, {
    extra: v.foto_id ? `<div class="fila" style="margin-bottom:12px">${[v.foto_id, v.foto2_id].filter(Boolean).map((id, n) => `<button type="button" class="btn chico" data-ver-foto="${id}">📷 Ver foto ${n + 1}</button>`).join('')}</div>` : '',
    borrar: v.id ? async () => {
      if (!await confirmar('¿Borrar este viaje? No se puede deshacer.', { si: 'Borrar', peligro: true })) return false;
      try { await api('viaje_borrar', { id: v.id }); toast('Viaje borrado'); return true; } catch (e) { toast(e.message, 'error'); return false; }
    } : null,
    alGuardar: async datos => {
      if (datos.hora) { const h = leerHora(datos.hora); if (!h) throw new Error('Escriba la hora así: 9:20 a. m.'); datos.hora = h; }
      if (datos.toneladas) { const t = aToneladas(datos.toneladas); if (!t || t > 100) throw new Error('Revise el peso.'); datos.toneladas = t; }
      if (datos.tarifa === null && datos.ruta_id) delete datos.tarifa;
      await api('viaje_guardar', { ...datos, id: v.id });
      toast('Viaje guardado');
    },
  });
  const r = await prom;
  if (r) alListo && alListo();
}
// El botón de foto dentro del formulario
document.addEventListener('click', async e => {
  const id = e.target.dataset?.verFoto;
  if (id) try { verFoto(await traerFoto(api, +id)); } catch (err) { toast(err.message, 'error'); }
});

export async function render(el) {
  const d = await datosAdmin();
  const f = filtroInicial('filtro_viajes');
  el.innerHTML = `<div class="encabezado"><h1>Viajes</h1><div class="fila">
      <button class="btn verde chico" id="excel">Excel</button><button class="btn primario chico" id="nuevo">+ Viaje</button></div></div>
    <div id="filtros"></div><div id="lista"></div>`;
  const cont = el.querySelector('#lista');
  let viajes = [];

  async function cargar() {
    barraFiltros(el.querySelector('#filtros'), f, d, cargar, { clave: 'filtro_viajes', estados: true });
    cargando(cont);
    try { viajes = (await api('viajes_lista', limpio(f))).viajes; pintar(); } catch (e) { error(cont, e); }
  }
  const abrir = v => editarViaje(v, d, cargar);
  function pintar() {
    if (!viajes.length) { cont.innerHTML = '<div class="tarjeta"><div class="vacio">No hay viajes con estos filtros.</div></div>'; return; }
    const tot = viajes.reduce((s, v) => ({ km: s.km + Number(v.km), tarifa: s.tarifa + Number(v.tarifa), costo: s.costo + Number(v.costo_estimado) }), { km: 0, tarifa: 0, costo: 0 });
    cont.innerHTML = `<p class="suave chico">${viajes.length} viajes · ${num(tot.km)} km · tarifas ${colones(tot.tarifa)} · lo que se ve aquí es lo que se exporta a Excel</p>
      <div class="tabla-caja solo-pc"><table class="tabla"><thead><tr><th>Fecha</th><th>Boleta</th><th>Folio</th><th>Foto</th><th>Camión</th><th>Chofer</th><th>Cliente</th><th>Material</th><th>Ruta</th><th class="num">Km</th><th class="num">Tarifa</th><th class="num">Ganancia</th><th>Estado</th></tr></thead>
      <tbody>${viajes.map((v, i) => `<tr class="click" data-i="${i}"><td>${fechaCorta(v.fecha).slice(0, 5)}</td><td>${esc(v.guia || '')}</td><td>${esc(v.folio || '')}</td><td>${v.foto_id ? `<a href="#" data-foto="${v.foto_id}">ver</a>` : ''}${v.foto2_id ? ` · <a href="#" data-foto="${v.foto2_id}">2</a>` : ''}</td>
        <td>${esc(v.camion)}</td><td>${esc(v.chofer || '')}</td><td>${esc(v.cliente || '')}</td><td>${esc(v.material || '')}</td><td>${esc(v.origen ? v.origen + ' → ' + v.cliente : '')}</td>
        <td class="num">${num(v.km)}</td><td class="num">${colones(v.tarifa)}</td><td class="num">${colones(v.tarifa - v.costo_estimado)}</td><td>${badge(v.estado)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="9">Total</td><td class="num">${num(tot.km)}</td><td class="num">${colones(tot.tarifa)}</td><td class="num">${colones(tot.tarifa - tot.costo)}</td><td></td></tr></tfoot></table></div>
      <div class="solo-cel">${viajes.map((v, i) => `<div class="item click" data-i="${i}"><div>
        <div class="t">${esc(v.camion)} · ${esc(v.cliente || '')}</div>
        <div class="s">${fechaCorta(v.fecha)} · ${esc(v.chofer || '')} · ${esc(v.material || '')} · ${num(v.km)} km</div>
        <div class="s">${colones(v.tarifa)}${v.guia ? ' · boleta ' + esc(v.guia) : ''}</div></div>${badge(v.estado)}</div>`).join('')}</div>`;
    cont.querySelectorAll('[data-i]').forEach(row => row.onclick = e => {
      if (e.target.dataset.foto) return;
      abrir(viajes[+row.dataset.i]);
    });
    cont.querySelectorAll('[data-foto]').forEach(a => a.onclick = async e => {
      e.preventDefault(); e.stopPropagation();
      try { verFoto(await traerFoto(api, +a.dataset.foto)); } catch (err) { toast(err.message, 'error'); }
    });
  }
  el.querySelector('#nuevo').onclick = () => abrir({});
  el.querySelector('#excel').onclick = () => {
    const filas = [['Fecha', 'Hora', 'Boleta', 'Folio', 'No. viaje', 'Camión', 'Chofer', 'Cliente', 'Material', 'Ruta', 'Km', 'Toneladas', 'Tarifa', 'Costo estimado', 'Ganancia estimada', 'Estado', 'Factura', 'Nota']];
    viajes.forEach(v => filas.push([fechaCorta(v.fecha), horaBonita(v.hora), v.guia || '', v.folio || '', v.num_viaje || '', v.camion, v.chofer || '', v.cliente || '', v.material || '', v.origen ? `${v.origen} → ${v.cliente}` : '',
      Number(v.km), v.toneladas != null ? Number(v.toneladas) : '', Number(v.tarifa), Number(v.costo_estimado), Number(v.tarifa) - Number(v.costo_estimado), ESTADOS[v.estado], v.factura || '', v.nota || '']));
    descargarExcel(`Viajes ${f.desde} a ${f.hasta}`, [{ nombre: 'Viajes', filas }]);
  };
  await cargar();
}
