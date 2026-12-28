// Cierre automático: si la app queda sin usar o minimizada los minutos que escogió el administrador, pide la contraseña.
import { rpc, sesion, enviando } from './api.js';
import { db } from './util.js';

const MINUTOS = 5;
export const minutosCierre = () => db.get('cierre_min') || MINUTOS;
export function ponerMinutos(n) { if (n) db.set('cierre_min', n); }

let alCerrar = () => {}, escrito = 0;
let foto = false, plazoFoto = 0; // con la cámara o la galería abierta se espera a que entre la foto antes de cerrar

const vencida = () => {
  const t = db.get('ultima_actividad') || 0;
  return !!sesion.token && Date.now() - t > minutosCierre() * 60000;
};

export function anotarActividad(ya = false) {
  if (!ya && Date.now() - escrito < 5000) return;
  escrito = Date.now();
  try { db.set('ultima_actividad', escrito); } catch { /* sin espacio */ }
}

function cerrar() {
  const token = sesion.token;
  foto = false; plazoFoto = 0;
  sesion.borrar();
  rpc('api', { p_token: token, p: { action: 'salir' } }).catch(() => {}); // sin señal, la base la descarta sola
  alCerrar();
}

// Devuelve true si la sesión ya se cerró o está por cerrarse
export function revisarCierre() {
  if (!vencida()) return false;
  if (document.hidden) return true; // se cierra al volver, cuando ya entró la foto
  if (foto) {
    plazoFoto ||= Date.now() + 5000;
    if (Date.now() < plazoFoto) { setTimeout(revisarCierre, 1000); return true; }
  }
  if (enviando()) { setTimeout(revisarCierre, 1000); return true; }
  cerrar();
  return true;
}

export function vigilarCierre(fn) {
  alCerrar = fn;
  // Con la versión anterior no se anotaba: se empieza a contar desde ahora
  if (!db.get('ultima_actividad')) anotarActividad(true);
  const usar = e => { if (e.isTrusted && !revisarCierre()) anotarActividad(); };
  ['pointerdown', 'keydown', 'input', 'touchmove', 'wheel'].forEach(t => document.addEventListener(t, usar, { capture: true, passive: true }));
  document.addEventListener('click', e => { if (e.target.matches?.('input[type=file]')) { foto = true; plazoFoto = 0; } }, true);
  document.addEventListener('change', e => { if (e.target.matches?.('input[type=file]')) { if (vencida()) plazoFoto = Date.now() + 5000; else foto = false; } }, true);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) revisarCierre(); });
  window.addEventListener('pageshow', revisarCierre);
  setInterval(revisarCierre, 10000);
}
