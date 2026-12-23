// Más: usuarios y choferes, clientes/rutas/materiales, diésel, gastos, contraseña, instalar y salir.
import { api, sesion } from './api.js';
import { esc, colones, num, fechaCorta, badge, toast, formulario, confirmar, hoy, opciones, traerFoto, verFoto, db } from './util.js';
import { datosAdmin, olvidar } from './datos.js';
import { VERSION } from './config.js';
import { filtroInicial } from './filtros.js';

export async function render(el) {
  const admin = sesion.perfil.rol === 'admin';
  const p = sesion.perfil;
  el.innerHTML = `<div class="${admin ? '' : 'chofer-max'}" style="max-width:640px">
    <h1>Más</h1>
    <p class="suave">${esc(p.nombre)} · ${esc(p.usuario)} · ${admin ? 'Administrador' : 'Chofer'}</p>
    <nav class="menu-mas">
      ${admin ? `
      <a href="#/mant" class="solo-cel"><span class="ico">🔧</span>Mantenimiento</a>
      <a href="#/cobros" class="solo-cel"><span class="ico">💵</span>Cobros</a>
      <a href="#/diesel" class="solo-cel"><span class="ico">⛽</span>Diésel</a>
      <a href="#/usuarios"><span class="ico">👥</span>Choferes y usuarios</a>
      <a href="#/clientes"><span class="ico">🏗️</span>Clientes, rutas y materiales</a>
      <a href="#/gastos"><span class="ico">🧾</span>Otros gastos (salarios, peajes, seguros…)</a>` : ''}
      <a href="#/clave"><span class="ico">🔑</span>Cambiar mi contraseña</a>
      <a href="#/instalar"><span class="ico">📲</span>Instalar en el teléfono</a>
      <a href="#" id="salir"><span class="ico">🚪</span>Salir</a>
    </nav>
    <p class="suave chico" style="text-align:center;margin-top:20px">Transportes San Miguel · versión ${VERSION}</p></div>`;
  el.querySelector('#salir').onclick = async e => {
    e.preventDefault();
    if (!await confirmar('¿Salir de la app en este teléfono?', { si: 'Salir' })) return;
    try { await api('salir'); } catch {}
    sesion.borrar(); olvidar(); db.del('borrador_viaje');
    location.hash = '#/'; location.reload();
  };
}

// ===== Usuarios / choferes =====
export async function usuarios(el) {
  const d = await datosAdmin(true);
  el.innerHTML = `<a href="#/mas" class="suave" style="text-decoration:none">‹ Más</a>
    <div class="encabezado" style="margin-top:6px"><h1>Choferes y usuarios</h1><button class="btn primario chico" id="nuevo">+ Usuario</button></div>
    <p class="suave chico">Cada persona entra con su usuario y contraseña. Al crear a alguien o cambiarle la contraseña, la app le pedirá cambiarla al entrar.</p>
    ${d.usuarios.map((u, i) => `<div class="item click" data-i="${i}" style="${u.activo ? '' : 'opacity:.55'}"><div>
      <div class="t">${esc(u.nombre)} <span class="suave chico">· ${esc(u.usuario)}</span></div>
      <div class="s">${u.rol === 'admin' ? 'Administrador' : 'Chofer'}${u.camion ? ' · ' + esc(u.camion) : ''}${u.telefono ? ' · ' + esc(u.telefono) : ''}${u.licencia_vence ? ` · licencia vence ${fechaCorta(u.licencia_vence)}` : ''}</div>
      ${u.licencia_vence && u.licencia_vence < hoy() ? '<div class="rojo chico">⚠ Licencia vencida</div>' : ''}</div>
      <div>${u.activo ? '' : '<span class="badge b-pagado">Inactivo</span>'}${u.debe_cambiar ? ' <span class="badge b-por_revisar">Clave temporal</span>' : ''}</div></div>`).join('')}`;
  const editar = async u => {
    const r = await formulario(u.id ? 'Editar usuario' : 'Nuevo usuario', [
      { k: 'nombre', label: 'Nombre completo', req: true },
      { k: 'usuario', label: 'Usuario para entrar', req: true, medio: true, ayuda: 'Sin espacios ni tildes. Ej.: luis.mora' },
      { k: 'rol', label: 'Rol', tipo: 'select', vacio: false, opciones: [['chofer', 'Chofer'], ['admin', 'Administrador']], medio: true },
      { k: 'camion_id', label: 'Camión asignado', tipo: 'select', vacio: 'Ninguno (escoge al enviar)', opciones: opciones(d.camiones.filter(c => c.activo || c.id === u.camion_id)), medio: true },
      { k: 'telefono', label: 'Teléfono', medio: true },
      { k: 'cedula', label: 'Cédula', medio: true },
      { k: 'licencia_vence', label: 'Licencia vence', tipo: 'date', medio: true },
      { k: 'clave', label: u.id ? 'Contraseña nueva (solo si la olvidó)' : 'Contraseña inicial', tipo: 'password', req: !u.id, ayuda: 'Mínimo 4 caracteres. Se le pedirá cambiarla al entrar.' },
      { k: 'activo', label: 'Activo (puede entrar)', tipo: 'check', def: true },
    ], u, {
      alGuardar: async datos => {
        if (!u.id) datos.usuario = (datos.usuario || '').toLowerCase();
        await api('usuario_guardar', { ...datos, id: u.id }); olvidar(); toast('Usuario guardado');
      },
    });
    if (r) usuarios(el);
  };
  el.querySelector('#nuevo').onclick = () => editar({ rol: 'chofer', activo: true });
  el.querySelectorAll('[data-i]').forEach(x => x.onclick = () => editar(d.usuarios[+x.dataset.i]));
}

// ===== Clientes, rutas y materiales =====
export async function clientes(el) {
  const d = await datosAdmin(true);
  el.innerHTML = `<a href="#/mas" class="suave" style="text-decoration:none">‹ Más</a>
    <h1 style="margin-top:6px">Clientes, rutas y materiales</h1>
    <div class="columnas">
      <div>
        <div class="encabezado"><h2>Rutas y km</h2><button class="btn primario chico" id="n-ruta" ${d.clientes.length ? '' : 'disabled'}>+ Ruta</button></div>
        <p class="suave chico">Cada ruta es: de dónde sale → a cuál cliente, con sus km y la tarifa sugerida. Los choferes escogen el cliente de esta lista y los km se calculan solos.</p>
        ${!d.rutas.length ? '<div class="tarjeta"><div class="vacio">Primero agregue un cliente y después sus rutas.</div></div>' : d.rutas.map((r, i) => `
          <div class="item click" data-ruta="${i}" style="${r.activo ? '' : 'opacity:.55'}"><div><div class="t">${esc(r.origen)} → ${esc(r.cliente)}</div>
          <div class="s">${num(r.km)} km · tarifa ${colones(r.tarifa)}</div></div>${r.activo ? '' : '<span class="badge b-pagado">Inactiva</span>'}</div>`).join('')}
      </div>
      <div>
        <div class="encabezado"><h2>Clientes</h2><button class="btn primario chico" id="n-cli">+ Cliente</button></div>
        ${d.clientes.map((c, i) => `<div class="item click" data-cli="${i}" style="${c.activo ? '' : 'opacity:.55'}"><div><div class="t">${esc(c.nombre)}</div>${c.telefono ? `<div class="s">${esc(c.telefono)}</div>` : ''}</div></div>`).join('') || '<p class="suave">Sin clientes.</p>'}
        <div class="encabezado" style="margin-top:18px"><h2>Materiales</h2><button class="btn primario chico" id="n-mat">+ Material</button></div>
        <div class="fila">${d.materiales.map((m, i) => `<span class="chip" data-mat="${i}" style="${m.activo ? '' : 'opacity:.55'}">${esc(m.nombre)}</span>`).join('')}</div>
      </div>
    </div>`;
  const recargar = () => clientes(el);
  const ruta = async (r = {}) => {
    if (await formulario(r.id ? 'Editar ruta' : 'Nueva ruta', [
      { k: 'origen', label: 'Sale de', req: true, ph: 'Ej.: Cartago', medio: true },
      { k: 'cliente_id', label: 'Cliente', tipo: 'select', opciones: opciones(d.clientes), req: true, medio: true },
      { k: 'km', label: 'Km del viaje', tipo: 'number', req: true, medio: true },
      { k: 'tarifa', label: 'Tarifa por viaje ₡', tipo: 'number', medio: true },
      { k: 'activo', label: 'Activa', tipo: 'check', def: true },
    ], r, { alGuardar: async x => { await api('ruta_guardar', { ...x, id: r.id }); olvidar(); toast('Ruta guardada'); } })) recargar();
  };
  const cliente = async (c = {}) => {
    if (await formulario(c.id ? 'Editar cliente' : 'Nuevo cliente', [
      { k: 'nombre', label: 'Nombre', req: true }, { k: 'telefono', label: 'Teléfono' }, { k: 'notas', label: 'Notas', tipo: 'textarea' },
      { k: 'activo', label: 'Activo', tipo: 'check', def: true },
    ], c, { alGuardar: async x => { await api('cliente_guardar', { ...x, id: c.id }); olvidar(); toast('Cliente guardado'); } })) recargar();
  };
  const material = async (m = {}) => {
    if (await formulario(m.id ? 'Editar material' : 'Nuevo material', [
      { k: 'nombre', label: 'Material', req: true }, { k: 'activo', label: 'Activo', tipo: 'check', def: true },
    ], m, { alGuardar: async x => { await api('material_guardar', { ...x, id: m.id }); olvidar(); toast('Material guardado'); } })) recargar();
  };
  el.querySelector('#n-ruta').onclick = () => ruta();
  el.querySelector('#n-cli').onclick = () => cliente();
  el.querySelector('#n-mat').onclick = () => material();
  el.querySelectorAll('[data-ruta]').forEach(x => x.onclick = () => ruta(d.rutas[+x.dataset.ruta]));
  el.querySelectorAll('[data-cli]').forEach(x => x.onclick = () => cliente(d.clientes[+x.dataset.cli]));
  el.querySelectorAll('[data-mat]').forEach(x => x.onclick = () => material(d.materiales[+x.dataset.mat]));
}

// ===== Diésel (administrador) =====
export async function diesel(el) {
  const d = await datosAdmin();
  const f = filtroInicial('filtro_diesel');
  const r = await api('diesel_lista', f);
  const tot = r.diesel.filter(x => x.estado !== 'devuelto').reduce((s, x) => ({ l: s.l + Number(x.litros), m: s.m + Number(x.monto) }), { l: 0, m: 0 });
  el.innerHTML = `<div class="encabezado"><h1>Diésel</h1><button class="btn primario chico" id="nuevo">+ Carga</button></div>
    <div class="filtros"><input type="date" class="entrada-fecha" id="desde" value="${f.desde}"><input type="date" class="entrada-fecha" id="hasta" value="${f.hasta}">
      <select id="cam"><option value="">Todos los camiones</option>${d.camiones.map(c => `<option value="${c.id}" ${String(c.id) === String(f.camion_id || '') ? 'selected' : ''}>${esc(c.nombre)}</option>`).join('')}</select></div>
    <p class="suave chico">${num(tot.l, 1)} litros · ${colones(tot.m)} · promedio ${tot.l ? colones(tot.m / tot.l) : '—'} por litro</p>
    ${!r.diesel.length ? '<div class="tarjeta"><div class="vacio">Sin cargas en estas fechas.</div></div>' : r.diesel.map((x, i) => `
      <div class="item click" data-i="${i}"><div><div class="t">${esc(x.camion)} · ${num(x.litros, 1)} L · ${colones(x.monto)}</div>
      <div class="s">${fechaCorta(x.fecha)} · ${esc(x.chofer || '')}${x.odometro ? ' · ' + num(x.odometro) + ' km' : ''}${x.estacion ? ' · ' + esc(x.estacion) : ''}</div></div>${badge(x.estado)}</div>`).join('')}`;
  const cambio = () => { f.desde = el.querySelector('#desde').value; f.hasta = el.querySelector('#hasta').value; f.camion_id = el.querySelector('#cam').value || null; db.set('filtro_diesel', f); diesel(el); };
  ['#desde', '#hasta', '#cam'].forEach(s => el.querySelector(s).onchange = cambio);
  const choferes = d.usuarios.filter(u => u.rol === 'chofer');
  el.querySelector('#nuevo').onclick = async () => {
    if (await formulario('Registrar carga de diésel', [
      { k: 'camion_id', label: 'Camión', tipo: 'select', opciones: opciones(d.camiones), req: true, medio: true },
      { k: 'chofer_id', label: 'Chofer', tipo: 'select', opciones: opciones(choferes), medio: true },
      { k: 'fecha', label: 'Fecha', tipo: 'date', req: true, medio: true },
      { k: 'litros', label: 'Litros', tipo: 'number', req: true, medio: true },
      { k: 'monto', label: 'Monto ₡', tipo: 'number', req: true, medio: true },
      { k: 'precio_litro', label: 'Precio por litro ₡', tipo: 'number', medio: true },
      { k: 'odometro', label: 'Odómetro (km)', tipo: 'number', medio: true },
      { k: 'estacion', label: 'Estación de servicio', medio: true },
    ], { fecha: hoy() }, { alGuardar: async x => { await api('diesel_nuevo', x); toast('Carga registrada'); } })) diesel(el);
  };
  el.querySelectorAll('[data-i]').forEach(it => it.onclick = async () => {
    const x = r.diesel[+it.dataset.i];
    const prom = formulario('Carga de diésel', [
      { k: 'camion_id', label: 'Camión', tipo: 'select', opciones: opciones(d.camiones), req: true, medio: true },
      { k: 'fecha', label: 'Fecha', tipo: 'date', req: true, medio: true },
      { k: 'litros', label: 'Litros', tipo: 'number', req: true, medio: true },
      { k: 'monto', label: 'Monto ₡', tipo: 'number', req: true, medio: true },
      { k: 'precio_litro', label: 'Precio por litro ₡', tipo: 'number', medio: true },
      { k: 'odometro', label: 'Odómetro (km)', tipo: 'number', medio: true },
      { k: 'estacion', label: 'Estación de servicio', medio: true },
      { k: 'estado', label: 'Estado', tipo: 'select', vacio: false, opciones: [['aprobado', 'Aprobado'], ['por_revisar', 'Por revisar'], ['devuelto', 'Devuelto']], medio: true },
      { k: 'nota', label: 'Nota', tipo: 'textarea' },
    ], x, {
      extra: x.foto_id ? `<div class="fila" style="margin-bottom:12px">${[x.foto_id, x.foto2_id].filter(Boolean).map((id, n) => `<button type="button" class="btn chico" data-foto-d="${id}">📷 Ver foto ${n + 1}</button>`).join('')}</div>` : '',
      borrar: async () => {
        if (!await confirmar('¿Borrar esta carga?', { si: 'Borrar', peligro: true })) return false;
        await api('diesel_borrar', { id: x.id }); toast('Borrada'); return true;
      },
      alGuardar: async v => { await api('diesel_guardar', { ...v, id: x.id }); toast('Guardado'); },
    });
    document.querySelectorAll('[data-foto-d]').forEach(b => b.onclick = async () => { try { verFoto(await traerFoto(api, +b.dataset.fotoD)); } catch (e) { toast(e.message, 'error'); } });
    if (await prom) diesel(el);
  });
}

// ===== Otros gastos =====
const TIPOS_GASTO = [['salario', 'Salario de chofer'], ['peaje', 'Peajes'], ['seguro', 'Seguro'], ['marchamo', 'Marchamo / RTV'], ['otro', 'Otro']];
export async function gastos(el) {
  const d = await datosAdmin();
  const f = filtroInicial('filtro_gastos');
  const r = await api('gastos_lista', f);
  el.innerHTML = `<a href="#/mas" class="suave" style="text-decoration:none">‹ Más</a>
    <div class="encabezado" style="margin-top:6px"><h1>Otros gastos</h1><button class="btn primario chico" id="nuevo">+ Gasto</button></div>
    <p class="suave chico">Salarios, peajes, seguros y otros. Si escoge un camión, se resta de la ganancia de ese camión; si no, cuenta como gasto general.</p>
    <div class="filtros"><input type="date" class="entrada-fecha" id="desde" value="${f.desde}"><input type="date" class="entrada-fecha" id="hasta" value="${f.hasta}"></div>
    <p class="suave chico">Total: ${colones(r.gastos.reduce((s, g) => s + Number(g.monto), 0))}</p>
    ${!r.gastos.length ? '<div class="tarjeta"><div class="vacio">Sin gastos en estas fechas.</div></div>' : r.gastos.map((g, i) => `
      <div class="item click" data-i="${i}"><div><div class="t">${esc((TIPOS_GASTO.find(t => t[0] === g.tipo) || [0, g.tipo])[1])}${g.descripcion ? ' · ' + esc(g.descripcion) : ''}</div>
      <div class="s">${fechaCorta(g.fecha)} · ${esc(g.camion || 'General')}</div></div><b>${colones(g.monto)}</b></div>`).join('')}`;
  const cambio = () => { f.desde = el.querySelector('#desde').value; f.hasta = el.querySelector('#hasta').value; db.set('filtro_gastos', f); gastos(el); };
  el.querySelector('#desde').onchange = cambio; el.querySelector('#hasta').onchange = cambio;
  const editar = async (g = { fecha: hoy(), tipo: 'salario' }) => {
    if (await formulario(g.id ? 'Editar gasto' : 'Nuevo gasto', [
      { k: 'tipo', label: 'Tipo', tipo: 'select', vacio: false, opciones: TIPOS_GASTO, medio: true },
      { k: 'fecha', label: 'Fecha', tipo: 'date', req: true, medio: true },
      { k: 'camion_id', label: 'Camión', tipo: 'select', vacio: 'General (ningún camión)', opciones: opciones(d.camiones), medio: true },
      { k: 'monto', label: 'Monto ₡', tipo: 'number', req: true, medio: true },
      { k: 'descripcion', label: 'Detalle', ph: 'Ej.: Salario Luis, 1.ª quincena' },
    ], g, {
      borrar: g.id ? async () => {
        if (!await confirmar('¿Borrar este gasto?', { si: 'Borrar', peligro: true })) return false;
        await api('gasto_borrar', { id: g.id }); toast('Borrado'); return true;
      } : null,
      alGuardar: async x => { await api('gasto_guardar', { ...x, id: g.id }); toast('Gasto guardado'); },
    })) gastos(el);
  };
  el.querySelector('#nuevo').onclick = () => editar();
  el.querySelectorAll('[data-i]').forEach(x => x.onclick = () => editar(r.gastos[+x.dataset.i]));
}

// ===== Cambiar contraseña =====
export async function clave(el) {
  el.innerHTML = `<div class="chofer-max" style="max-width:480px"><a href="#/mas" class="suave" style="text-decoration:none">‹ Más</a>
    <h1 style="margin-top:6px">Cambiar mi contraseña</h1>
    <form class="tarjeta" id="f"><div class="campos">
      <label class="campo"><span>Contraseña actual</span><input type="password" id="actual" autocomplete="current-password"></label>
      <label class="campo"><span>Contraseña nueva (mínimo 4)</span><input type="password" id="nueva" autocomplete="new-password"></label>
      <label class="campo"><span>Repita la nueva</span><input type="password" id="repetir" autocomplete="new-password"></label></div>
      <button class="btn primario grande ancho" style="margin-top:16px">Guardar</button></form></div>`;
  el.querySelector('#f').onsubmit = async e => {
    e.preventDefault();
    const nueva = el.querySelector('#nueva').value;
    if (nueva !== el.querySelector('#repetir').value) return toast('Las contraseñas nuevas no coinciden', 'error');
    try {
      const r = await api('cambiar_clave', { actual: el.querySelector('#actual').value, nueva });
      sesion.perfilNuevo(r.perfil); toast('Contraseña cambiada'); location.hash = '#/mas';
    } catch (err) { toast(err.message, 'error'); }
  };
}

// ===== Cómo instalar =====
export async function instalar(el) {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  el.innerHTML = `<div class="chofer-max"><a href="#/mas" class="suave" style="text-decoration:none">‹ Más</a>
    <h1 style="margin-top:6px">Instalar en el teléfono</h1>
    <div class="tarjeta" style="${ios ? 'border-color:var(--acento)' : ''}"><h3>iPhone</h3><ol>
      <li>Abra esta página en <b>Safari</b>.</li><li>Toque el botón <b>Compartir</b> (cuadro con flecha hacia arriba).</li>
      <li>Escoja <b>“Agregar a inicio”</b> y toque <b>Agregar</b>.</li><li>Abra la app desde el ícono de San Miguel.</li></ol></div>
    <div class="tarjeta" style="${!ios ? 'border-color:var(--acento)' : ''}"><h3>Android</h3><ol>
      <li>Abra esta página en <b>Chrome</b>.</li><li>Toque el menú <b>⋮</b> (arriba a la derecha).</li>
      <li>Escoja <b>“Instalar app”</b> o <b>“Agregar a pantalla principal”</b>.</li><li>Abra la app desde el ícono de San Miguel.</li></ol>
      <button class="btn primario oculto" id="instalar-ya">Instalar ahora</button></div>
    <p class="suave chico">En la computadora se usa como página web normal; Chrome y Edge también permiten instalarla con el ícono ⊕ de la barra de direcciones.</p></div>`;
  if (window.__instalar) {
    const b = el.querySelector('#instalar-ya'); b.classList.remove('oculto');
    b.onclick = async () => { window.__instalar.prompt(); window.__instalar = null; b.classList.add('oculto'); };
  }
}
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); window.__instalar = e; });
