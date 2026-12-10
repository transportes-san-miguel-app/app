// Mantenimiento por camión: llantas, aceite y servicios (administrador)
import { api } from './api.js';
import { esc, colones, num, fechaCorta, toast, formulario, confirmar, hoy, opciones } from './util.js';
import { datosAdmin } from './datos.js';
import { bloqueAceite } from './ui_chofer.js';

const TIPOS = { aceite: 'Cambio de aceite', llantas: 'Llantas', servicio: 'Servicio', reparacion: 'Reparación', otro: 'Otro' };

export async function render(el) {
  const [d, r] = await Promise.all([datosAdmin(), api('mant_lista')]);
  let filtro = '';
  function pintar() {
    const lista = r.mantenimientos.filter(m => !filtro || String(m.camion_id) === filtro);
    el.innerHTML = `<div class="encabezado"><h1>Mantenimiento</h1><button class="btn primario chico" id="nuevo">+ Registrar</button></div>
      <div class="rejilla">${r.estado.map(c => `<div class="tarjeta"><b>${esc(c.nombre)}</b> <span class="suave chico">· ${num(c.odometro)} km</span><div style="margin-top:8px">${bloqueAceite(c)}</div></div>`).join('')}</div>
      <div class="encabezado" style="margin-top:20px"><h2>Historial (último año)</h2>
        <select id="filtro" style="width:auto"><option value="">Todos los camiones</option>${d.camiones.map(c => `<option value="${c.id}" ${String(c.id) === filtro ? 'selected' : ''}>${esc(c.nombre)}</option>`).join('')}</select></div>
      ${!lista.length ? '<div class="tarjeta"><div class="vacio">Sin registros todavía.</div></div>' : lista.map((m, i) => `
        <div class="item click" data-i="${r.mantenimientos.indexOf(m)}"><div><div class="t">${esc(TIPOS[m.tipo])} · ${esc(m.camion)}</div>
        <div class="s">${fechaCorta(m.fecha)}${m.odometro != null ? ' · ' + num(m.odometro) + ' km' : ''}${m.descripcion ? ' · ' + esc(m.descripcion) : ''}</div></div>
        <b>${colones(m.costo)}</b></div>`).join('')}
      <p class="suave chico" style="margin-top:10px">Total mostrado: ${colones(lista.reduce((s, m) => s + Number(m.costo), 0))}</p>`;
    el.querySelector('#filtro').onchange = e => { filtro = e.target.value; pintar(); };
    el.querySelector('#nuevo').onclick = () => editar({ fecha: hoy(), camion_id: filtro || '' });
    el.querySelectorAll('[data-i]').forEach(x => x.onclick = () => editar(r.mantenimientos[+x.dataset.i]));
  }
  async function editar(m) {
    const res = await formulario(m.id ? 'Editar mantenimiento' : 'Registrar mantenimiento', [
      { k: 'camion_id', label: 'Camión', tipo: 'select', opciones: opciones(d.camiones), req: true },
      { k: 'tipo', label: 'Tipo', tipo: 'select', opciones: Object.entries(TIPOS), req: true, medio: true },
      { k: 'fecha', label: 'Fecha', tipo: 'date', req: true, medio: true },
      { k: 'odometro', label: 'Odómetro (km)', tipo: 'number', medio: true, ayuda: 'Importante en cambios de aceite' },
      { k: 'costo', label: 'Costo ₡', tipo: 'number', medio: true },
      { k: 'descripcion', label: 'Detalle', tipo: 'textarea', ph: 'Ej.: 2 llantas delanteras' },
    ], m, {
      borrar: m.id ? async () => {
        if (!await confirmar('¿Borrar este registro?', { si: 'Borrar', peligro: true })) return false;
        await api('mant_borrar', { id: m.id }); toast('Borrado'); return true;
      } : null,
      alGuardar: async datos => { await api('mant_guardar', { ...datos, id: m.id }); toast('Guardado'); },
    });
    if (res) render(el);
  }
  pintar();
}
