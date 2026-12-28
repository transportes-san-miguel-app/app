// Camiones: lista, ficha con rentabilidad y edición (administrador)
import { api } from './api.js';
import { esc, colones, num, toast, formulario, hoy, inicioMes, mesNombre, opciones } from './util.js';
import { datosAdmin, olvidar } from './datos.js';
import { barrasMeses } from './ui_tablero.js';
import { bloqueAceite } from './ui_chofer.js';
import { cambiarChofer } from './ui_mantener.js';

export async function editarCamion(c = {}, choferes = []) {
  const r = await formulario(c.id ? 'Editar camión' : 'Nuevo camión', [
    { k: 'nombre', label: 'Nombre (como lo conocen)', req: true, ph: 'Ej.: Kenworth Azul' },
    { k: 'placa', label: 'Placa', medio: true },
    { k: 'marca', label: 'Marca y modelo', medio: true },
    { k: 'anio', label: 'Año', tipo: 'number', medio: true },
    { k: 'odometro', label: 'Odómetro actual (km)', tipo: 'number', medio: true },
    { k: 'aceite_cada_km', label: 'Cambio de aceite cada (km)', tipo: 'number', def: 10000, medio: true },
    { k: 'rendimiento_ref', label: 'Rendimiento normal (km/L)', tipo: 'number', medio: true, ayuda: 'Vacío = se usa su promedio' },
    { k: 'costo_km', label: 'Costo estimado por km ₡', tipo: 'number', ayuda: 'Para estimar la ganancia de cada viaje. Vacío = se calcula solo con los gastos de los últimos 3 meses.' },
    { k: 'notas', label: 'Notas', tipo: 'textarea' },
    { k: 'activo', label: 'Activo (aparece para escoger)', tipo: 'check', def: true },
  ], { ...c, costo_km: Number(c.costo_km) || '', rendimiento_ref: Number(c.rendimiento_ref) || '' }, {
    alGuardar: async datos => { const x = await api('camion_guardar', { ...datos, id: c.id }); olvidar();
      toast(c.activo && !datos.activo && choferes.length ? `Camión desactivado. Sin camión: ${choferes.join(', ')}` : 'Camión guardado'); return x; },
  });
  return r;
}

export async function render(el) {
  const [d, m] = await Promise.all([datosAdmin(true), api('mant_lista', { desde: hoy() })]);
  const estado = Object.fromEntries(m.estado.map(e => [e.id, e]));
  el.innerHTML = `<div class="encabezado"><h1>Camiones</h1><button class="btn primario chico" id="nuevo">+ Camión</button></div>
    ${!d.camiones.length ? '<div class="tarjeta"><div class="vacio">Todavía no hay camiones. Toque “+ Camión” para agregar el primero.</div></div>' : ''}
    <div class="rejilla">${d.camiones.map(c => {
      const e = estado[c.id];
      const choferes = d.usuarios.filter(u => u.camion_id === c.id && u.activo).map(u => u.nombre);
      let aceite = '';
      if (e?.ultimo_aceite?.odometro != null) {
        const faltan = e.ultimo_aceite.odometro + e.aceite_cada_km - e.odometro;
        aceite = `<div class="chico ${faltan <= 0 ? 'rojo' : faltan < 1000 ? 'amarillo' : 'suave'}">Aceite: ${faltan <= 0 ? 'ya toca cambio' : 'faltan ' + num(faltan) + ' km'}</div>`;
      }
      return `<div class="tarjeta click" data-id="${c.id}" style="${c.activo ? '' : 'opacity:.55'}">
        <div class="fila entre sin-corte"><b style="font-size:1.15rem">${esc(c.nombre)}</b>${c.activo ? `<span class="suave chico" style="white-space:nowrap">${num(c.odometro)} km</span>` : '<span class="badge b-pagado">Inactivo</span>'}</div>
        <div class="suave chico">${esc([c.placa, c.marca, c.anio].filter(Boolean).join(' · ') || '—')}</div>
        ${aceite}
        ${c.activo ? `<div class="fila entre sin-corte" style="margin-top:8px"><span>${choferes.length ? `👤 <b>${esc(choferes.join(', '))}</b>` : '<span class="amarillo">Sin chofer</span>'}</span>
          <button class="btn chico" data-chofer="${c.id}">${choferes.length ? 'Cambiar' : 'Asignar'}</button></div>` : ''}</div>`;
    }).join('')}</div>`;
  el.querySelector('#nuevo').onclick = async () => { if (await editarCamion()) render(el); };
  el.querySelectorAll('[data-chofer]').forEach(b => { b.onclick = async e => {
    e.stopPropagation();
    if (await cambiarChofer(d.camiones.find(c => c.id === +b.dataset.chofer), d)) render(el);
  }; });
  el.querySelectorAll('[data-id]').forEach(c => c.onclick = () => { location.hash = '#/camion/' + c.dataset.id; });
}

export async function detalle(el, params) {
  const id = +params[0];
  const d = await datosAdmin();
  const c = d.camiones.find(x => x.id === id);
  if (!c) { location.hash = '#/camiones'; return; }
  let modo = 'mes';
  const h = hoy();
  const [mc] = await Promise.all([api('mi_camion', { id })]);

  async function pintar() {
    const t = await api('tablero', { camion_id: id, desde: modo === 'mes' ? inicioMes(h) : h.slice(0, 4) + '-01-01', hasta: h });
    const r = t.ranking[0] || { ganancia: t.ingresos - t.costos, viajes: 0, km: 0 };
    const gan = t.ingresos - t.costos;
    const choferes = d.usuarios.filter(u => u.camion_id === id && u.activo).map(u => u.nombre);
    el.innerHTML = `<a href="#/camiones" class="suave" style="text-decoration:none">‹ Camiones</a>
      <div class="encabezado" style="margin-top:6px"><h1>${esc(c.nombre)}</h1><button class="btn chico" id="editar">Editar</button></div>
      <p class="suave" style="margin-top:-8px">${esc([c.placa, c.marca, c.anio].filter(Boolean).join(' · '))}${choferes.length ? ' · Chofer: ' + esc(choferes.join(', ')) : ''} · Odómetro ${num(mc.camion.odometro)} km</p>
      <div class="segmento" style="width:100%;max-width:420px;margin-bottom:12px"><button data-m="mes" class="${modo === 'mes' ? 'activo' : ''}" style="flex:1">Este mes</button><button data-m="anio" class="${modo === 'anio' ? 'activo' : ''}" style="flex:1">Acumulado ${h.slice(0, 4)}</button></div>
      <div class="columnas"><div>
        <div class="tarjeta"><div class="etiqueta">${modo === 'mes' ? 'Ganancia de ' + mesNombre(+h.slice(5, 7) - 1) : 'Ganancia acumulada ' + h.slice(0, 4)}</div>
          <div class="cifra-grande ${gan < 0 ? 'rojo' : 'verde'}" style="font-size:2.4rem">${colones(gan)}</div>
          <div class="suave chico">${num(r.viajes)} viajes · ${num(r.km)} km${r.por_km != null ? ' · ' + colones(r.por_km) + ' por km' : ''} · ingresos ${colones(t.ingresos)} · costos ${colones(t.costos)}</div></div>
        <div class="rejilla dos" style="margin-top:12px">
          <div class="tarjeta"><div class="etiqueta">Rendimiento</div><div class="cifra">${r.kml ? num(r.kml, 1) + ' km/L' : '—'}</div>
            <div class="chico ${r.alerta ? 'amarillo' : 'verde'}">${r.alerta ? `⚠ ${r.alerta}% menos de lo normal` : r.kml ? 'normal' : 'faltan cargas de diésel'}</div></div>
          <div class="tarjeta"><div class="etiqueta">Llantas + aceite</div><div class="cifra">${r.llantas_aceite_km != null ? colones(r.llantas_aceite_km) + '/km' : '—'}</div>
            <div class="suave chico">${colones(r.llantas_aceite || 0)} ${modo === 'mes' ? 'este mes' : 'este año'}</div></div>
        </div></div>
        <div><div class="tarjeta"><b>Últimos 6 meses</b> <span class="suave chico">(millones ₡)</span>${barrasMeses(t.por_mes, { bajo: true })}</div>
        <div class="tarjeta">${bloqueAceite(mc.camion)}</div>
        <div class="fila" style="margin-top:12px"><a class="btn chico" href="#/mant">🔧 Mantenimiento</a></div></div>
      </div>`;
    el.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { modo = b.dataset.m; pintar(); });
    el.querySelector('#editar').onclick = async () => { if (await editarCamion(c, choferes)) { location.hash = '#/camiones'; } };
  }
  await pintar();
}
