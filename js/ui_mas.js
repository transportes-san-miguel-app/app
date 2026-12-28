// Más: usuarios y choferes, clientes/rutas/materiales, diésel, gastos, contraseña, instalar y salir.
import { api, sesion } from './api.js';
import { esc, colones, num, fechaCorta, badge, toast, formulario, confirmar, hoy, opciones, traerFoto, verFoto, db, maneja } from './util.js';
import { datosAdmin, olvidar } from './datos.js';
import { VERSION } from './config.js';
import { filtroInicial } from './filtros.js';
import { coincide } from './buscar.js';
import { avisoLicencias, estadoLicencia, textoLicencia } from './ui_mantener.js';

export async function render(el) {
  const admin = sesion.admin;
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
      <a href="#/clientes"><span class="ico">🏗️</span>Listas de las boletas (clientes, rutas, materiales)</a>
      <a href="#/tarifas"><span class="ico">🛣️</span>Km y tarifas</a>
      <a href="#/gastos"><span class="ico">🧾</span>Otros gastos (salarios, peajes, seguros…)</a>${p.principal ? `
      <a href="#/historial"><span class="ico">🕘</span>Historial de cambios</a>` : ''}` : ''}
      ${admin ? '<a href="#/seguridad"><span class="ico">🔒</span>Seguridad (cierre automático)</a>' : ''}
      <a href="#/clave"><span class="ico">🔑</span>Cambiar mi contraseña</a>
      <a href="#/instalar"><span class="ico">📲</span>Instalar en el teléfono</a>
      <a href="#" id="salir"><span class="ico">🚪</span>Salir</a>
    </nav>
    ${admin ? '' : '<p class="suave chico" style="margin-top:16px">Si va a limpiar el navegador, envíe primero lo que tenga a medias. Lo que ya envió no se pierde.</p>'}
    <p class="suave chico" style="text-align:center;margin-top:20px">Transportes San Miguel · versión ${VERSION}</p></div>`;
  el.querySelector('#salir').onclick = async e => {
    e.preventDefault();
    if (!await confirmar('¿Salir de la app en este teléfono?', { si: 'Salir' })) return;
    try { await api('salir'); } catch {}
    sesion.borrar(); olvidar();
    location.hash = '#/'; location.reload();
  };
}

// ===== Usuarios / choferes =====
const TIPOS_LICENCIA = ['B1', 'B2', 'B3', 'B4', 'D', 'E1', 'E2', 'Otra'];
export async function usuarios(el) {
  const d = await datosAdmin(true);
  // Primero las licencias vencidas, luego las que están por vencer
  const orden = u => !u.activo ? 3 : ({ vencida: 0, pronto: 1 }[estadoLicencia(u)] ?? 2);
  const gente = d.usuarios.map((u, i) => [u, i]).sort((a, b) => orden(a[0]) - orden(b[0]) || a[1] - b[1]).map(x => x[0]);
  const yo = sesion.perfil;
  el.innerHTML = `<a href="#/mas" class="suave" style="text-decoration:none">‹ Más</a>
    <div class="encabezado" style="margin-top:6px"><h1>Choferes y usuarios</h1><button class="btn primario chico" id="nuevo">+ Usuario</button></div>
    <p class="suave chico">Cada persona entra con su usuario y contraseña. Al crear a alguien o cambiarle la contraseña, la app le pedirá cambiarla al entrar.</p>
    ${avisoLicencias(d.usuarios)}
    <div class="buscador"><span>🔍</span><input type="text" id="busca" autocomplete="off" aria-label="Buscar" placeholder="Buscar…"></div>
    ${gente.map((u, i) => `<div class="item click" data-i="${i}" style="${u.activo ? '' : 'opacity:.55'}"><div>
      <div class="t">${esc(u.nombre)} <span class="suave chico">· ${esc(u.usuario)}</span></div>
      <div class="s">${u.rol === 'admin' ? (u.tambien_chofer ? 'Administrador y chofer' : 'Administrador') : 'Chofer'}${u.camion ? ' · ' + esc(u.camion) : ''}${maneja(u) && !u.camion ? ' · sin camión' : ''}${u.telefono ? ' · ' + esc(u.telefono) : ''}</div>
      ${textoLicencia(u)}</div>
      <div>${u.activo ? '' : '<span class="badge b-pagado">Inactivo</span>'}${u.debe_cambiar ? ' <span class="badge b-por_revisar">Clave temporal</span>' : ''}</div></div>`).join('')}`;
  const editar = async u => {
    const r = await formulario(u.id ? 'Editar usuario' : 'Nuevo usuario', [
      { k: 'nombre', label: 'Nombre completo', req: true },
      { k: 'usuario', label: 'Usuario para entrar', req: true, medio: true, ayuda: 'Sin espacios ni tildes. Ej.: luis.mora' },
      { k: 'camion_id', label: 'Camión asignado', tipo: 'select', vacio: 'Ninguno (escoge al enviar)', opciones: opciones(d.camiones.filter(c => c.activo || c.id === u.camion_id)), medio: true },
      { k: 'telefono', label: 'Teléfono', medio: true },
      { k: 'cedula', label: 'Cédula', medio: true },
      { tipo: 'titulo', label: '¿Qué puede hacer?' },
      { k: 'es_admin', label: 'Administrador', tipo: 'check', def: false },
      { k: 'es_chofer', label: 'Chofer (sube viajes y diésel)', tipo: 'check', def: false },
      { tipo: 'titulo', label: 'Licencia' },
      { k: 'licencia_tipo', label: 'Tipo', tipo: 'select', opciones: TIPOS_LICENCIA.map(t => [t, t]), medio: true },
      { k: 'licencia_vence', label: 'Vence', tipo: 'date', medio: true },
      { tipo: 'titulo', label: 'Entrada a la app' },
      { k: 'clave', label: u.id ? 'Contraseña nueva (solo si la olvidó)' : 'Contraseña inicial', tipo: 'password', req: !u.id, ayuda: 'Mínimo 4 caracteres. Se le pedirá cambiarla al entrar.' },
      { k: 'activo', label: 'Activo (puede entrar)', tipo: 'check', def: true },
      ...(yo.principal && u.id !== yo.id ? [{ k: 'principal', label: 'Ve el historial de cambios (solo administradores)', tipo: 'check', def: false }] : []),
    ], { ...u, es_admin: u.rol === 'admin', es_chofer: maneja(u) }, {
      alGuardar: async ({ es_admin, es_chofer, ...datos }) => {
        if (!es_admin && !es_chofer) throw new Error('Marque si es administrador, chofer o los dos.');
        datos.rol = es_admin ? 'admin' : 'chofer'; datos.tambien_chofer = es_admin && es_chofer;
        if (!u.id) datos.usuario = (datos.usuario || '').toLowerCase();
        await api('usuario_guardar', { ...datos, id: u.id }); olvidar(); toast('Usuario guardado');
      },
    });
    if (!r) return;
    if (u.id === yo.id) { // se cambió a sí mismo: que el menú quede al día
      sesion.perfilNuevo((await api('yo')).perfil); location.reload(); return;
    }
    usuarios(el);
  };
  el.querySelector('#nuevo').onclick = () => editar({ rol: 'chofer', activo: true });
  el.querySelectorAll('[data-i]').forEach(x => x.onclick = () => editar(gente[+x.dataset.i]));
  el.querySelector('#busca').oninput = e => el.querySelectorAll('[data-i]').forEach(x => {
    const u = gente[+x.dataset.i]; x.classList.toggle('oculto', !coincide([u.nombre, u.usuario, u.camion].filter(Boolean).join(' '), e.target.value.trim()));
  });
}

// ===== Listas de las boletas: clientes, rutas, materiales y lugares de entrega =====
let pestana = 'clientes';
export async function clientes(el) {
  let d = await datosAdmin(true);
  const activos = l => l.filter(x => x.activo);
  const inactivo = '<span class="badge b-pagado">Inactivo</span>';
  const LISTAS = {
    clientes: { txt: 'Clientes', uno: 'Cliente', nota: 'Al chofer le salen los clientes activos que tengan al menos una ruta.',
      items: () => d.clientes.map(c => {
        const rutas = activos(d.rutas).filter(r => r.cliente_id === c.id).length, e = d.entregas.find(x => x.id === c.entrega_id);
        return { x: c, t: c.nombre, s: [`Se entrega en: ${e ? e.nombre : 'donde el cliente'}`, d.materiales.filter(m => (c.materiales || []).includes(m.id)).map(m => m.nombre).join(', '), c.telefono].filter(Boolean).join(' · '),
          alerta: c.activo && !rutas ? 'Sin ruta: no le sale al chofer' : '', marca: c.da_folio ? '<span class="badge b-aprobado">Da folio</span>' : '' };
      }),
      guardar: 'cliente_guardar', campos: c => [
        { k: 'nombre', label: 'Nombre', req: true, ayuda: c.id ? 'Si lo cambia, también cambia en los viajes viejos.' : '' }, { k: 'telefono', label: 'Teléfono' },
        { k: 'entrega_id', label: 'Se entrega en (lo normal)', tipo: 'select', vacio: 'Donde el cliente', opciones: opciones(d.entregas.filter(e => e.activo || e.id === c.entrega_id)) },
        { k: 'materiales', label: 'Materiales que lleva', tipo: 'varios', ayuda: 'Le salen de primeros al chofer; los demás quedan abajo.', opciones: opciones(d.materiales.filter(m => m.activo || (c.materiales || []).includes(m.id))) },
        { k: 'notas', label: 'Notas', tipo: 'textarea' },
        { k: 'da_folio', label: 'Da boleta con folio (el chofer llena Boleta Cliente)', tipo: 'check', def: false },
        { k: 'activo', label: 'Activo', tipo: 'check', def: true }] },
    rutas: { txt: 'Rutas y km', uno: 'Ruta', nota: 'De dónde sale → a cuál cliente, con sus km y la tarifa sugerida. El chofer no ve la tarifa.',
      items: () => d.rutas.map(r => ({ x: r, t: `${r.origen} → ${r.cliente}`, s: `${num(r.km)} km · tarifa ${colones(r.tarifa)}` })),
      guardar: 'ruta_guardar', campos: () => [
        { k: 'origen', label: 'Sale de', req: true, ph: 'Ej.: Cartago', medio: true },
        { k: 'cliente_id', label: 'Cliente', tipo: 'select', opciones: opciones(d.clientes), req: true, medio: true },
        { k: 'km', label: 'Km del viaje', tipo: 'number', req: true, medio: true },
        { k: 'tarifa', label: 'Tarifa por viaje ₡', tipo: 'number', medio: true },
        { k: 'activo', label: 'Activa', tipo: 'check', def: true }] },
    materiales: { txt: 'Materiales', uno: 'Material', nota: 'Cuáles lleva cada cliente se marca en Clientes.',
      items: () => d.materiales.map(m => ({ x: m, t: m.nombre })),
      guardar: 'material_guardar', campos: () => [
        { k: 'nombre', label: 'Material', req: true },
        { k: 'activo', label: 'Activo', tipo: 'check', def: true }] },
    entregas: { txt: 'Lugares de entrega', uno: 'Lugar', nota: 'Para cuando se entrega en un lugar con otro nombre que el del cliente.',
      items: () => d.entregas.map(e => ({ x: e, t: e.nombre })),
      guardar: 'entrega_guardar', campos: () => [{ k: 'nombre', label: 'Lugar de entrega', req: true }, { k: 'activo', label: 'Activo', tipo: 'check', def: true }] },
  };
  d.entregas ||= [];
  let busca = '';
  const editar = async (L, x = {}) => {
    const r = await formulario(`${x.id ? 'Editar' : 'Agregar'} ${L.uno.toLowerCase()}`, L.campos(x), x, {
      alGuardar: async datos => { await api(L.guardar, { ...datos, id: x.id }); olvidar(); toast('Guardado'); },
    });
    if (!r) return;
    d = await datosAdmin(true); d.entregas ||= []; lista();
  };
  function lista() {
    const L = LISTAS[pestana], items = L.items().filter(i => coincide(i.t, busca));
    const caja = el.querySelector('#items');
    caja.innerHTML = items.map((i, n) => `<div class="item click" data-n="${n}" style="${i.x.activo ? '' : 'opacity:.55'}"><div><div class="t">${esc(i.t)}</div>
      ${i.s ? `<div class="s">${esc(i.s)}</div>` : ''}${i.alerta ? `<div class="amarillo chico">${esc(i.alerta)}</div>` : ''}</div><div>${i.x.activo ? i.marca || '' : inactivo}</div></div>`).join('')
      || `<div class="tarjeta"><div class="vacio">${busca ? `No aparece “${esc(busca)}”.` : 'Todavía no hay nada aquí.'}</div></div>`;
    caja.querySelectorAll('[data-n]').forEach(e => { e.onclick = () => editar(L, items[+e.dataset.n].x); });
  }
  function pintar() {
    const L = LISTAS[pestana];
    el.innerHTML = `<div style="max-width:760px"><a href="#/mas" class="suave" style="text-decoration:none">‹ Más</a>
      <div class="encabezado" style="margin-top:6px"><h1>Listas de las boletas</h1><button class="btn primario chico" id="nuevo">+ ${L.uno}</button></div>
      <div class="segmento pestanas">${Object.entries(LISTAS).map(([k, x]) => `<button data-p="${k}" class="${k === pestana ? 'activo' : ''}">${x.txt}</button>`).join('')}</div>
      <div class="buscador"><span>🔍</span><input type="text" id="busca" autocomplete="off" aria-label="Buscar" placeholder="Buscar…" value="${esc(busca)}"></div>
      <p class="suave chico">${L.nota} Nada se borra: se desactiva y los viajes viejos quedan igual.</p><div id="items"></div></div>`;
    el.querySelector('#nuevo').onclick = () => editar(L);
    el.querySelector('#busca').oninput = e => { busca = e.target.value.trim(); lista(); };
    el.querySelectorAll('[data-p]').forEach(b => { b.onclick = () => { pestana = b.dataset.p; busca = ''; pintar(); }; });
    lista();
  }
  pintar();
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
  const choferes = d.usuarios.filter(maneja);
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
      { k: 'chofer_id', label: 'Chofer', tipo: 'select', opciones: opciones(d.usuarios.filter(u => maneja(u) || u.id === x.chofer_id)), medio: true },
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
