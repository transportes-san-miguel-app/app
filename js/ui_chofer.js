// Pantallas del chofer: nuevo viaje paso a paso, diésel, mis viajes y mi camión. Sin precios.
import { api, sesion } from './api.js';
import { esc, db, toast, num, fechaCorta, badge, comprimirFoto, cargando, error, traerFoto, verFoto, leerNumero } from './util.js';
import { catalogos } from './datos.js';

const vacio = () => ({ id: null, foto: null, camion_id: null, ruta_id: null, material_id: null, guia: '' });

function zonaFoto(foto, texto) {
  return `<label class="zona-foto" id="zona">
    <input type="file" accept="image/*" capture="environment" id="archivo" hidden>
    ${foto ? `<img src="${esc(foto)}" alt="Foto"><span class="btn chico">📷 Tomar otra foto</span>`
           : `<span class="ico">📷</span><b style="font-size:1.2rem">${esc(texto)}</b><span class="suave">Toque aquí para abrir la cámara</span>`}
  </label>`;
}
function conectarFoto(el, alListo) {
  el.querySelector('#archivo').onchange = async e => {
    const f = e.target.files[0];
    if (!f) return;
    const z = el.querySelector('#zona');
    z.innerHTML = '<div class="rueda"></div><span class="suave">Preparando la foto…</span>';
    try { alListo(await comprimirFoto(f)); } catch (err) { toast(err.message, 'error'); alListo(null); }
  };
}

// ===== Nuevo viaje =====
export async function nuevoViaje(el, params) {
  const cat = await catalogos();
  const p = sesion.perfil;
  const fijo = p.camion_id && cat.camiones.find(c => c.id === p.camion_id);
  const unSolo = cat.camiones.length === 1 ? cat.camiones[0] : null;
  let b = db.get('borrador_viaje') || vacio();

  if (params[0]) { // corregir un viaje devuelto
    const r = await api('mis_viajes');
    const v = r.viajes.find(x => String(x.id) === params[0] && x.estado === 'devuelto');
    if (!v) { location.hash = '#/misviajes'; return; }
    b = { id: v.id, foto: null, foto_id: v.foto_id, nota: v.nota, camion_id: v.camion_id, ruta_id: v.ruta_id, material_id: v.material_id, guia: v.guia || '' };
  } else if (b.id) b = vacio();

  if (fijo || unSolo) b.camion_id = (fijo || unSolo).id;
  const pasos = ['foto', ...(fijo || unSolo ? [] : ['camion']), 'cliente', 'material'];
  let paso = 0;
  const guardar = () => { if (!b.id) { try { db.set('borrador_viaje', b); } catch { /* foto muy grande */ } } };

  const ruta = () => cat.rutas.find(r => r.id === b.ruta_id);
  const camion = () => cat.camiones.find(c => c.id === b.camion_id);
  const material = () => cat.materiales.find(m => m.id === b.material_id);

  function pintar() {
    const actual = pasos[paso];
    const hechos = [];
    if (b.foto || b.foto_id) hechos.push('Foto boleta ✓');
    if (camion()) hechos.push(camion().nombre + ' ✓');
    if (ruta() && actual !== 'cliente') hechos.push(ruta().cliente + ' ✓');
    let cuerpo = '';
    if (actual === 'foto') {
      cuerpo = `<div class="pregunta">Foto de la boleta</div>
        ${b.id && !b.foto ? `<p class="suave">Si la foto anterior estaba mal, tome otra. Si no, toque Siguiente.</p>` : ''}
        ${zonaFoto(b.foto, 'Tomar foto de la guía o factura')}`;
    } else if (actual === 'camion') {
      cuerpo = `<div class="pregunta">¿Cuál camión?</div><div class="opciones-grandes">
        ${cat.camiones.map(c => `<button class="opcion ${c.id === b.camion_id ? 'elegida' : ''}" data-cam="${c.id}"><b>${esc(c.nombre)}</b><small>${esc(c.placa || '')}</small></button>`).join('')}</div>`;
    } else if (actual === 'cliente') {
      cuerpo = `<div class="pregunta">¿Para cuál cliente?</div>
        ${cat.rutas.length ? `<div class="opciones-grandes">${cat.rutas.map(r => `<button class="opcion ${r.id === b.ruta_id ? 'elegida' : ''}" data-ruta="${r.id}">
          <b>${esc(r.cliente)}</b><small>desde ${esc(r.origen)} · ${num(r.km)} km</small></button>`).join('')}</div>`
          : `<div class="vacio">Todavía no hay clientes con ruta. Avísele al administrador.</div>`}`;
    } else {
      cuerpo = `<div class="pregunta">¿Qué material?</div><div class="opciones-grandes">
        ${cat.materiales.map(m => `<button class="opcion ${m.id === b.material_id ? 'elegida' : ''}" data-mat="${m.id}"><b>${esc(m.nombre)}</b></button>`).join('')}</div>
        <label class="campo" style="margin-top:16px"><span>Número de guía o factura (si lo tiene)</span>
          <input type="text" inputmode="numeric" id="guia" value="${esc(b.guia)}" placeholder="Ej.: 48213"></label>
        ${ruta() ? `<p class="suave">Ruta: ${esc(ruta().origen)} → ${esc(ruta().cliente)} · ${num(ruta().km)} km (se calcula solo)</p>` : ''}`;
    }
    const ultimo = paso === pasos.length - 1;
    el.innerHTML = `<div class="chofer-max">
      ${b.id ? `<div class="aviso-banda">Corrigiendo viaje devuelto${b.nota ? ': ' + esc(b.nota) : ''}</div>` : ''}
      <div class="fila entre"><span class="suave">${b.id ? 'Corregir viaje' : 'Nuevo viaje'}</span><span class="suave">Paso ${paso + 1} de ${pasos.length}</span></div>
      <div class="pasos">${pasos.map((_, i) => `<i class="${i <= paso ? 'hecho' : ''}"></i>`).join('')}</div>
      ${hechos.length ? `<div class="hechos">${hechos.map(h => `<span class="chip">${esc(h)}</span>`).join('')}</div>` : ''}
      ${cuerpo}
      <div class="botones-paso">
        <button class="btn grande" id="atras" ${paso === 0 && !b.id ? 'disabled' : ''}>${paso === 0 && b.id ? 'Cancelar' : 'Atrás'}</button>
        <button class="btn primario grande" id="sig">${ultimo ? (b.id ? 'Reenviar viaje' : 'Enviar viaje') : 'Siguiente'}</button>
      </div>
      ${ultimo ? '<p class="suave chico" style="text-align:center">El viaje quedará “Por revisar”.</p>' : ''}
    </div>`;

    if (actual === 'foto') conectarFoto(el, f => { if (f) b.foto = f; guardar(); pintar(); });
    el.querySelectorAll('[data-cam]').forEach(x => x.onclick = () => { b.camion_id = +x.dataset.cam; guardar(); paso++; pintar(); });
    el.querySelectorAll('[data-ruta]').forEach(x => x.onclick = () => { b.ruta_id = +x.dataset.ruta; guardar(); paso++; pintar(); });
    el.querySelectorAll('[data-mat]').forEach(x => x.onclick = () => {
      b.material_id = +x.dataset.mat; b.guia = el.querySelector('#guia').value; guardar(); pintar();
    });
    const g = el.querySelector('#guia'); if (g) g.oninput = () => { b.guia = g.value; guardar(); };
    el.querySelector('#atras').onclick = () => {
      if (paso === 0 && b.id) { location.hash = '#/misviajes'; return; }
      if (paso > 0) { paso--; pintar(); }
    };
    el.querySelector('#sig').onclick = () => siguiente(actual, ultimo);
  }

  async function siguiente(actual, ultimo) {
    if (actual === 'foto' && !b.foto && !b.foto_id) return toast('Primero tome la foto de la boleta', 'error');
    if (actual === 'camion' && !b.camion_id) return toast('Escoja el camión', 'error');
    if (actual === 'cliente' && !b.ruta_id) return toast('Escoja el cliente', 'error');
    if (!ultimo) { paso++; pintar(); return; }
    if (!b.material_id) return toast('Escoja el material', 'error');
    const btn = el.querySelector('#sig');
    btn.disabled = true; btn.textContent = 'Enviando…';
    try {
      await api(b.id ? 'viaje_reenviar' : 'viaje_nuevo', {
        id: b.id, foto: b.foto, camion_id: b.camion_id, ruta_id: b.ruta_id, material_id: b.material_id, guia: b.guia,
      });
      db.del('borrador_viaje');
      el.innerHTML = `<div class="chofer-max" style="text-align:center;padding-top:40px">
        <div style="font-size:4rem">✅</div><div class="pregunta">¡Viaje enviado!</div>
        <p class="suave">Quedó “Por revisar”. El administrador lo va a revisar.</p>
        <div class="fila" style="justify-content:center;margin-top:20px">
          <a class="btn grande" href="#/misviajes">Mis viajes</a><button class="btn primario grande" id="otro">Otro viaje</button></div></div>`;
      el.querySelector('#otro').onclick = () => { location.hash = '#/viaje'; nuevoViaje(el, []); };
    } catch (e) {
      toast(e.message, 'error');
      btn.disabled = false; btn.textContent = b.id ? 'Reenviar viaje' : 'Enviar viaje';
    }
  }
  pintar();
}

// ===== Diésel =====
export async function diesel(el) {
  const cat = await catalogos();
  const p = sesion.perfil;
  const fijo = p.camion_id && cat.camiones.find(c => c.id === p.camion_id);
  let foto = null;
  let datos = { camion_id: fijo?.id || (cat.camiones.length === 1 ? cat.camiones[0].id : ''), litros: '', monto: '', odometro: '' };

  function pintar() {
    el.innerHTML = `<div class="chofer-max">
      <div class="pregunta">Carga de diésel</div>
      ${zonaFoto(foto, 'Foto del odómetro o de la factura')}
      <div class="campos" style="margin-top:16px">
        ${fijo ? `<div class="campo"><span>Camión</span><div class="entrada" style="display:flex;align-items:center">${esc(fijo.nombre)}</div></div>`
               : `<label class="campo"><span>Camión</span><select id="camion"><option value="">Escoja…</option>
                  ${cat.camiones.map(c => `<option value="${c.id}" ${String(c.id) === String(datos.camion_id) ? 'selected' : ''}>${esc(c.nombre)}</option>`).join('')}</select></label>`}
        <label class="campo medio"><span>Litros</span><input type="text" inputmode="decimal" id="litros" value="${esc(datos.litros)}" placeholder="Ej.: 180"></label>
        <label class="campo medio"><span>Monto pagado ₡</span><input type="text" inputmode="numeric" id="monto" value="${esc(datos.monto)}" placeholder="Ej.: 135000"></label>
        <label class="campo"><span>Kilometraje del odómetro (si lo ve)</span><input type="text" inputmode="numeric" id="odometro" value="${esc(datos.odometro)}" placeholder="Ej.: 430450"></label>
      </div>
      <button class="btn primario grande ancho" id="enviar" style="margin-top:18px">Enviar carga</button>
      <p class="suave chico" style="text-align:center">Quedará “Por revisar”.</p></div>`;
    const leer = () => {
      datos.litros = el.querySelector('#litros').value; datos.monto = el.querySelector('#monto').value;
      datos.odometro = el.querySelector('#odometro').value;
      if (!fijo) datos.camion_id = el.querySelector('#camion').value;
    };
    conectarFoto(el, f => { leer(); if (f) foto = f; pintar(); });
    el.querySelector('#enviar').onclick = async e => {
      leer();
      const litros = leerNumero(datos.litros), monto = leerNumero(datos.monto), odo = leerNumero(datos.odometro);
      if (!datos.camion_id) return toast('Escoja el camión', 'error');
      if (!litros || litros <= 0) return toast('Escriba los litros', 'error');
      if (!monto || monto <= 0) return toast('Escriba el monto pagado', 'error');
      e.target.disabled = true; e.target.textContent = 'Enviando…';
      try {
        await api('diesel_nuevo', { camion_id: datos.camion_id, litros, monto, odometro: odo, foto });
        el.innerHTML = `<div class="chofer-max" style="text-align:center;padding-top:40px"><div style="font-size:4rem">⛽</div>
          <div class="pregunta">¡Carga enviada!</div><p class="suave">Quedó “Por revisar”.</p>
          <a class="btn primario grande" href="#/viaje" style="margin-top:16px">Volver</a></div>`;
      } catch (err) { toast(err.message, 'error'); e.target.disabled = false; e.target.textContent = 'Enviar carga'; }
    };
  }
  pintar();
}

// ===== Mis viajes =====
export async function misViajes(el) {
  const r = await api('mis_viajes');
  let pest = 'viajes';
  function pintar() {
    const lista = pest === 'viajes' ? r.viajes : r.diesel;
    el.innerHTML = `<div class="chofer-max">
      <div class="encabezado"><h1>Mis viajes</h1>
        <div class="segmento"><button data-p="viajes" class="${pest === 'viajes' ? 'activo' : ''}">Viajes</button><button data-p="diesel" class="${pest === 'diesel' ? 'activo' : ''}">Diésel</button></div></div>
      <p class="suave chico">Últimos 60 días</p>
      ${!lista.length ? '<div class="vacio">Todavía no hay nada aquí.</div>' : lista.map(v => pest === 'viajes' ? `
        <div class="item"><div>
          <div class="t">${esc(v.cliente || '')} · ${esc(v.material || '')}</div>
          <div class="s">${fechaCorta(v.fecha)} · ${esc(v.camion)} · ${num(v.km)} km${v.guia ? ' · guía #' + esc(v.guia) : ''}</div>
          ${v.estado === 'devuelto' && v.nota ? `<div class="rojo chico" style="margin-top:4px">Motivo: ${esc(v.nota)}</div>` : ''}
        </div><div style="text-align:right">${badge(v.estado)}
          ${v.estado === 'devuelto' ? `<div style="margin-top:8px"><a class="btn chico primario" href="#/viaje/${v.id}">Corregir</a></div>` : ''}
          ${v.foto_id ? `<div style="margin-top:6px"><button class="btn chico" data-foto="${v.foto_id}">Foto</button></div>` : ''}</div></div>` : `
        <div class="item"><div><div class="t">${num(v.litros, 2)} litros</div>
          <div class="s">${fechaCorta(v.fecha)} · ${esc(v.camion)}${v.odometro ? ' · ' + num(v.odometro) + ' km' : ''}</div>
          ${v.estado === 'devuelto' && v.nota ? `<div class="rojo chico">Motivo: ${esc(v.nota)}</div>` : ''}</div>${badge(v.estado)}</div>`).join('')}
    </div>`;
    el.querySelectorAll('[data-p]').forEach(b => b.onclick = () => { pest = b.dataset.p; pintar(); });
    el.querySelectorAll('[data-foto]').forEach(b => b.onclick = async () => {
      try { verFoto(await traerFoto(api, +b.dataset.foto)); } catch (e) { toast(e.message, 'error'); }
    });
  }
  pintar();
}

// ===== Mi camión =====
export async function miCamion(el) {
  const r = await api('mi_camion');
  const c = r.camion;
  if (!c) {
    el.innerHTML = `<div class="chofer-max"><h1>Mi camión</h1><div class="vacio">No tiene un camión asignado. Avísele al administrador.</div></div>`;
    return;
  }
  el.innerHTML = `<div class="chofer-max">
    <span class="suave">Mi camión</span><h1>${esc(c.nombre)}</h1>
    <p class="suave">${esc([c.placa, c.marca, c.anio].filter(Boolean).join(' · '))}</p>
    <div class="rejilla dos">
      <div class="tarjeta"><div class="etiqueta">Odómetro</div><div class="cifra">${num(c.odometro)} km</div></div>
      <div class="tarjeta"><div class="etiqueta">Este mes</div><div class="cifra">${num(c.viajes_mes)} viajes</div><div class="suave chico">${num(c.km_mes)} km</div></div>
    </div>
    <div class="tarjeta" style="margin-top:12px">${bloqueAceite(c)}</div>
  </div>`;
}

export function bloqueAceite(c) {
  const ua = c.ultimo_aceite;
  if (!ua || ua.odometro == null) {
    return `<b>Cambio de aceite</b><p class="suave chico">Todavía no hay un cambio de aceite registrado con kilometraje.</p>
      ${c.ultimas_llantas ? `<p class="suave chico">Llantas: ${fechaCorta(c.ultimas_llantas.fecha)}</p>` : ''}`;
  }
  const toca = ua.odometro + c.aceite_cada_km;
  const faltan = toca - c.odometro;
  const pct = Math.max(0, Math.min(100, ((c.odometro - ua.odometro) / c.aceite_cada_km) * 100));
  return `<div class="fila entre"><b>Cambio de aceite</b><span class="${faltan <= 0 ? 'rojo' : faltan < 1000 ? 'amarillo' : 'naranja'}">${faltan <= 0 ? `pasado por ${num(-faltan)} km` : `faltan ${num(faltan)} km`}</span></div>
    <div class="progreso ${faltan <= 0 ? 'malo' : ''}"><i style="width:${pct}%"></i></div>
    <div class="suave chico">Último: ${fechaCorta(ua.fecha)} a ${num(ua.odometro)} km · toca a los ${num(toca)} km${c.ultimas_llantas ? ` · Llantas: ${fechaCorta(c.ultimas_llantas.fecha)}${c.ultimas_llantas.descripcion ? ' (' + esc(c.ultimas_llantas.descripcion) + ')' : ''}` : ''}</div>`;
}
