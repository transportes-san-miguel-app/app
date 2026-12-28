// Lista de viajes con filtros, corrección y exportación (administrador)
import { api } from './api.js';
import { esc, db, colones, num, fechaCorta, badge, ESTADOS, toast, cargando, error, formulario, confirmar, traerFoto, verFoto, opciones, hoy, inicioMes, finMes, sumarMeses, horaBonita, toneladas } from './util.js';
import { aToneladas, leerHora } from './boleta.js';
import { datosAdmin } from './datos.js';
import { filtroInicial } from './filtros.js';
import { buscadorViajes, buscaNumero, modernizar, pedido } from './buscar.js';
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
    { k: 'entrega_id', label: 'Se entrega en', tipo: 'select', vacio: 'Donde el cliente', opciones: opciones((d.entregas || []).filter(e => e.activo || e.id === v.entrega_id)), medio: true },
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

const CLAVE = 'filtro_viajes', GUARDADOS = 'filtros_guardados_filtro_viajes';

export async function render(el) {
  const d = await datosAdmin();
  const f = modernizar(filtroInicial(CLAVE), d);
  el.innerHTML = `<div class="encabezado"><h1>Viajes</h1><div class="fila">
      <button class="btn verde chico" id="excel">Excel</button><button class="btn primario chico" id="nuevo">+ Viaje</button></div></div>
    <div id="buscador"></div><div id="fechas"></div><div id="lista"></div>`;
  const cont = el.querySelector('#lista');
  let viajes = [], turno = 0;

  // Fechas y filtros guardados
  function pintarFechas() {
    const h = hoy(), pasado = sumarMeses(h, -1), num2 = buscaNumero(f);
    const rangos = { mes: ['Este mes', inicioMes(h), h], pasado: ['Mes pasado', pasado, finMes(pasado)], anio: ['Este año', h.slice(0, 4) + '-01-01', h] };
    const es = k => !f.todas && !num2 && f.desde === rangos[k][1] && f.hasta === rangos[k][2];
    const guardados = db.get(GUARDADOS) || [];
    const caja = el.querySelector('#fechas');
    caja.innerHTML = `<div class="filtros">
        <input type="date" class="entrada-fecha" data-f="desde" value="${f.todas || num2 ? '' : esc(f.desde)}" aria-label="Desde">
        <input type="date" class="entrada-fecha" data-f="hasta" value="${f.todas || num2 ? '' : esc(f.hasta)}" aria-label="Hasta">
        ${Object.entries(rangos).map(([k, x]) => `<button class="chip ${es(k) ? 'activo' : ''}" data-r="${k}">${x[0]}</button>`).join('')}
        <button class="chip ${f.todas || num2 ? 'activo' : ''}" data-r="todas">Todas</button>
        <button class="chip" data-guardar>★ Guardar filtro</button>
        ${guardados.map((g, i) => `<span class="chip" data-g="${i}">★ ${esc(g.nombre)} <b data-borrar-g="${i}" title="Borrar">×</b></span>`).join('')}
      </div>${num2 ? '<p class="suave chico" style="margin-top:-6px">Los números se buscan en todas las fechas.</p>' : ''}`;
    caja.querySelectorAll('[data-f]').forEach(i => { i.onchange = () => {
      if (!i.value) return;
      const era = f.todas; f.todas = false; f[i.dataset.f] = i.value;
      if (era && i.dataset.f === 'desde' && f.hasta < f.desde) f.hasta = hoy();
      cambiar();
    }; });
    caja.querySelectorAll('[data-r]').forEach(b => { b.onclick = () => {
      if (b.dataset.r === 'todas') f.todas = true;
      else { f.todas = false; [, f.desde, f.hasta] = rangos[b.dataset.r]; }
      cambiar();
    }; });
    caja.querySelector('[data-guardar]').onclick = async () => {
      const r = await formulario('Guardar filtro', [{ k: 'nombre', label: 'Nombre del filtro', ph: 'Ej.: CEMPRO por cobrar', req: true }]);
      if (!r) return;
      const g = db.get(GUARDADOS) || [];
      g.push({ nombre: r.nombre.trim().slice(0, 30), filtro: { q: f.q, todas: !!f.todas }, desde: f.desde, hasta: f.hasta });
      db.set(GUARDADOS, g); toast('Filtro guardado'); pintarFechas();
    };
    caja.querySelectorAll('[data-g]').forEach(c => { c.onclick = e => {
      const g = db.get(GUARDADOS) || [], i = +c.dataset.g;
      if (e.target.dataset.borrarG !== undefined) { g.splice(i, 1); db.set(GUARDADOS, g); pintarFechas(); return; }
      const x = modernizar({ ...g[i].filtro }, d);
      f.q = [...x.q]; f.todas = !!x.todas; f.desde = g[i].desde; f.hasta = g[i].hasta;
      cambiar();
    }; });
  }
  function cambiar(seguir) { db.set(CLAVE, f); cargar(seguir === true); }

  async function cargar(seguir = false) {
    const mio = ++turno;
    const contar = buscadorViajes(el.querySelector('#buscador'), f, d, cambiar);
    if (seguir && window.innerWidth > 800) el.querySelector('#buscador [data-q]').focus();
    pintarFechas();
    cargando(cont);
    try {
      const r = (await api('viajes_lista', pedido(f))).viajes;
      if (mio !== turno) return;
      viajes = r; contar(viajes); pintar();
    } catch (e) { if (mio === turno) error(cont, e); }
  }
  const abrir = v => editarViaje(v, d, () => cargar());
  function pintar() {
    if (!viajes.length) { cont.innerHTML = '<div class="tarjeta"><div class="vacio">No hay viajes con lo que buscó.</div></div>'; return; }
    const tot = viajes.reduce((s, v) => ({ km: s.km + Number(v.km), tarifa: s.tarifa + Number(v.tarifa), costo: s.costo + Number(v.costo_estimado) }), { km: 0, tarifa: 0, costo: 0 });
    cont.innerHTML = `<p class="suave chico">${viajes.length} viajes · ${num(tot.km)} km · tarifas ${colones(tot.tarifa)} · lo que se ve aquí es lo que se exporta a Excel</p>
      <div class="tabla-caja solo-pc"><table class="tabla centrada"><thead><tr><th>Fecha</th><th>Boleta</th><th>Folio</th><th>No. viaje</th><th>Foto</th><th>Camión</th><th>Chofer</th><th>Cliente</th><th>Material</th><th>Ruta</th><th class="num">Km</th><th class="num">Tarifa</th><th class="num">Ganancia</th><th>Estado</th></tr></thead>
      <tbody>${viajes.map((v, i) => `<tr class="click" data-i="${i}"><td>${fechaCorta(v.fecha).slice(0, 5)}</td><td>${esc(v.guia || '')}</td><td>${esc(v.folio || '')}</td><td>${esc(v.num_viaje || '')}</td><td>${v.foto_id ? `<a href="#" data-foto="${v.foto_id}">ver</a>` : ''}${v.foto2_id ? ` · <a href="#" data-foto="${v.foto2_id}">2</a>` : ''}</td>
        <td>${esc(v.camion)}</td><td>${esc(v.chofer || '')}</td><td>${esc(v.cliente || '')}</td><td>${esc(v.material || '')}</td><td>${esc(v.origen ? v.origen + ' → ' + v.cliente : '')}</td>
        <td class="num">${num(v.km)}</td><td class="num">${colones(v.tarifa)}</td><td class="num">${colones(v.tarifa - v.costo_estimado)}</td><td>${badge(v.estado)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="10">Total</td><td class="num">${num(tot.km)}</td><td class="num">${colones(tot.tarifa)}</td><td class="num">${colones(tot.tarifa - tot.costo)}</td><td></td></tr></tfoot></table></div>
      <div class="solo-cel">${viajes.map((v, i) => `<div class="item click" data-i="${i}"><div>
        <div class="t">${esc(v.camion)} · ${esc(v.cliente || '')}</div>
        <div class="s">${fechaCorta(v.fecha)} · ${esc(v.chofer || '')} · ${esc(v.material || '')} · ${num(v.km)} km</div>
        <div class="s">${colones(v.tarifa)}${v.guia ? ' · boleta ' + esc(v.guia) : ''}${v.num_viaje ? ' · viaje ' + esc(v.num_viaje) : ''}</div></div>${badge(v.estado)}</div>`).join('')}</div>`;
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
    const filas = [['Fecha', 'Hora', 'Boleta', 'Folio', 'No. viaje', 'Camión', 'Chofer', 'Cliente', 'Material', 'Ruta', 'Se entrega en', 'Km', 'Toneladas', 'Tarifa', 'Costo estimado', 'Ganancia estimada', 'Estado', 'Factura', 'Nota']];
    viajes.forEach(v => filas.push([fechaCorta(v.fecha), horaBonita(v.hora), v.guia || '', v.folio || '', v.num_viaje || '', v.camion, v.chofer || '', v.cliente || '', v.material || '', v.origen ? `${v.origen} → ${v.cliente}` : '', v.entrega || v.cliente || '',
      Number(v.km), v.toneladas != null ? Number(v.toneladas) : '', Number(v.tarifa), Number(v.costo_estimado), Number(v.tarifa) - Number(v.costo_estimado), ESTADOS[v.estado], v.factura || '', v.nota || '']));
    descargarExcel(f.todas || buscaNumero(f) ? 'Viajes' : `Viajes ${f.desde} a ${f.hasta}`, [{ nombre: 'Viajes', filas }]);
  };
  await cargar();
}
