// Arranque, menú y navegación entre pantallas.
import { VERSION } from './config.js';
import { api, sesion, cuandoSeVence } from './api.js';
import { $, db, esc, toast, cargando, error } from './util.js';
import { pantallaEntrada, pantallaCambiarClave } from './ui_login.js';

import * as tablero from './ui_tablero.js';
import * as revisar from './ui_revisar.js';
import * as viajes from './ui_viajes.js';
import * as camiones from './ui_camiones.js';
import * as mant from './ui_mant.js';
import * as cobros from './ui_cobros.js';
import * as mas from './ui_mas.js';
import * as mantener from './ui_mantener.js';
import { seguridad } from './ui_seguridad.js';
import { vigilarCierre, revisarCierre, ponerMinutos } from './cierre.js';
import { olvidar } from './datos.js';
import * as chofer from './ui_chofer.js';

// iPhone: bloquear el gesto de pellizcar para acercar (el resto lo hace el viewport)
document.addEventListener('gesturestart', e => e.preventDefault());
document.addEventListener('dblclick', e => { if (matchMedia('(pointer: coarse)').matches) e.preventDefault(); }, { passive: false });

const MENU_ADMIN = [
  { id: 'tablero', txt: 'Tablero', ico: '📊', abajo: true },
  { id: 'revisar', txt: 'Revisar', ico: '✅', abajo: true, cuenta: true },
  { id: 'viajes', txt: 'Viajes', ico: '🚚', abajo: true },
  { id: 'camiones', txt: 'Camiones', ico: '🛻', abajo: true },
  { id: 'mant', txt: 'Mantenimiento', ico: '🔧' },
  { id: 'cobros', txt: 'Cobros', ico: '💵' },
  { id: 'diesel', txt: 'Diésel', ico: '⛽' },
  { id: 'mas', txt: 'Más', ico: '☰', abajo: true },
];
const MENU_CHOFER = [
  { id: 'viaje', txt: 'Viaje', ico: '🚚', abajo: true },
  { id: 'cargar', txt: 'Diésel', ico: '⛽', abajo: true },
  { id: 'misviajes', txt: 'Mis viajes', ico: '📋', abajo: true },
  { id: 'micamion', txt: 'Mi camión', ico: '🛻', abajo: true },
  { id: 'mas', txt: 'Más', ico: '☰', abajo: true },
];

const VISTAS_ADMIN = {
  tablero: tablero.render, revisar: revisar.render, viajes: viajes.render, camiones: camiones.render,
  camion: camiones.detalle, mant: mant.render, cobros: cobros.render, diesel: mas.diesel, mas: mas.render,
  usuarios: mas.usuarios, clientes: mas.clientes, gastos: mas.gastos, tarifas: mantener.tarifas, historial: mantener.historial, clave: mas.clave, instalar: mas.instalar, seguridad,
};
const VISTAS_CHOFER = {
  viaje: chofer.nuevoViaje, cargar: chofer.diesel, misviajes: chofer.misViajes, micamion: chofer.miCamion,
  mas: mas.render, clave: mas.clave, instalar: mas.instalar,
};

let pendientes = 0, cerradaSola = false;

const esAdmin = () => sesion.admin;

function ruta() {
  const h = location.hash.replace(/^#\/?/, '');
  const [vista, ...resto] = h.split('/');
  return { vista: vista || (esAdmin() ? 'tablero' : 'viaje'), params: resto.map(decodeURIComponent) };
}

function armarMarco() {
  const menu = esAdmin() ? MENU_ADMIN : MENU_CHOFER;
  const p = sesion.perfil;
  $('#app').innerHTML = `<div class="app">
    <header class="arriba">
      <a class="marca" href="#/"><img src="icons/logo_claro.png" alt="">SAN MIGUEL</a>
      <nav class="nav-arriba">${menu.map(m => `<a href="#/${m.id}" data-v="${m.id}">${esc(m.txt)}${m.cuenta ? '<span class="cuenta oculto"></span>' : ''}</a>`).join('')}</nav>
      <span class="quien">${esc(p.nombre)} · ${esAdmin() ? 'Administrador' : 'Chofer'}</span>
      ${sesion.dosRoles ? `<button class="btn chico cambiar-modo" id="modo">⇄ ${esAdmin() ? 'Modo chofer' : 'Administrar'}</button>` : ''}
    </header>
    <main class="contenido" id="vista"></main>
    <nav class="nav-abajo">${menu.filter(m => m.abajo).map(m => `<a href="#/${m.id}" data-v="${m.id}"><span class="ico">${m.ico}</span>${esc(m.txt)}${m.cuenta ? '<span class="cuenta oculto"></span>' : ''}</a>`).join('')}</nav>
  </div>`;
  if ($('#modo')) $('#modo').onclick = () => {
    sesion.ponerModo(esAdmin() ? 'chofer' : 'admin');
    olvidar(); db.del('catalogos'); // la copia del otro modo puede traer precios
    history.replaceState(null, '', '#/');
    iniciar();
  };
}

function marcarMenu(vista) {
  const grupo = { camion: 'camiones', usuarios: 'mas', clientes: 'mas', gastos: 'mas', tarifas: 'mas', historial: 'mas', clave: 'mas', instalar: 'mas', seguridad: 'mas' }[vista] || vista;
  document.querySelectorAll('[data-v]').forEach(a => a.classList.toggle('activo', a.dataset.v === grupo));
}

export function ponerPendientes(n) {
  pendientes = n;
  document.querySelectorAll('.cuenta').forEach(c => { c.textContent = n; c.classList.toggle('oculto', !n); });
}
export async function actualizarPendientes() {
  if (!esAdmin()) return;
  try { const r = await api('pendientes'); ponerPendientes(r.n); } catch {}
}

async function mostrar() {
  if (!sesion.token) return pantallaEntrada(() => { cerradaSola = false; iniciar(); }, cerradaSola);
  if (sesion.perfil?.debe_cambiar) return pantallaCambiarClave(iniciar);
  if (!$('.app')) armarMarco();
  const { vista, params } = ruta();
  const vistas = esAdmin() ? VISTAS_ADMIN : VISTAS_CHOFER;
  const fn = vistas[vista];
  const el = $('#vista');
  if (!fn) { location.hash = '#/'; return; }
  marcarMenu(vista);
  window.scrollTo(0, 0);
  cargando(el);
  try { await fn(el, params); } catch (e) { console.error(e); error(el, e); }
}

function iniciar() {
  $('#app').innerHTML = '';
  if (sesion.token && !sesion.perfil?.debe_cambiar) {
    actualizarPendientes();
    // Revisa en segundo plano que la sesión siga viva y el perfil al día
    api('yo').then(r => {
      const antes = JSON.stringify(sesion.perfil);
      sesion.perfilNuevo(r.perfil); ponerMinutos(r.cierre_min);
      if (antes !== JSON.stringify(r.perfil)) { $('#app').innerHTML = ''; mostrar(); }
    }).catch(() => {});
  }
  mostrar();
}

function alEntrada() { // quita todo lo que se estuviera viendo
  document.querySelectorAll('.modal-fondo').forEach(x => x.remove());
  document.body.classList.remove('con-modal');
  $('#app').innerHTML = '';
}

cuandoSeVence((msg, cambiar) => {
  if (cambiar) { const p = sesion.perfil; if (p) { p.debe_cambiar = true; sesion.perfilNuevo(p); } }
  alEntrada(); cerradaSola = !cambiar;
  if (msg) toast(msg, 'error');
  mostrar();
});

window.addEventListener('hashchange', mostrar);
// Tocar la pestaña en la que ya está vuelve a cargarla
document.addEventListener('click', e => {
  const a = e.target.closest('a[data-v]');
  if (a && a.getAttribute('href') === location.hash) { e.preventDefault(); mostrar(); }
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) actualizarPendientes(); });
setInterval(() => { if (!document.hidden) actualizarPendientes(); }, 90000);

// ===== App instalable: service worker y aviso de versión nueva =====
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  // La primera vez que se instala (o después de limpiar el navegador) no se recarga: borraría lo que está escribiendo
  let recargado = false, primera = !navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then(reg => {
    const avisar = w => {
      if (document.querySelector('.banda-version')) return;
      const b = document.createElement('div');
      b.className = 'banda-version';
      b.innerHTML = 'Hay una versión nueva <button>Actualizar ahora</button>';
      b.querySelector('button').onclick = () => { primera = false; w.postMessage('activar'); };
      document.body.appendChild(b);
    };
    if (reg.waiting && navigator.serviceWorker.controller) avisar(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w && w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) avisar(w); });
    });
    setInterval(() => reg.update().catch(() => {}), 30 * 60 * 1000);
  }).catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (primera) { primera = false; return; } if (!recargado) { recargado = true; location.reload(); } });
}

// Los borradores de la 1.2.0 no decían de quién eran: quedan para quien tenía la sesión abierta
const viejo = db.get('borrador_viaje');
if (viejo && sesion.perfil && !db.get('borrador_viaje.' + sesion.perfil.id)) { db.del('borrador_viaje'); try { db.set('borrador_viaje.' + sesion.perfil.id, viejo); } catch { /* sin espacio */ } }
db.del('borrador_viaje');
const ult = db.get('ultimo_usuario');
if (ult && !ult.id && sesion.perfil?.usuario === ult.usuario) db.set('ultimo_usuario', { ...ult, id: sesion.perfil.id });

console.info('Transportes San Miguel', VERSION);
vigilarCierre(() => { olvidar(); alEntrada(); cerradaSola = true; mostrar(); });
if (!revisarCierre()) iniciar();
