import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { db } from './util.js';

export const sesion = {
  get token() { return db.get('sesion')?.token || null; },
  get perfil() { return db.get('sesion')?.perfil || null; },
  guardar(token, perfil) { db.set('sesion', { token, perfil }); },
  perfilNuevo(perfil) { const s = db.get('sesion'); if (s) { s.perfil = perfil; db.set('sesion', s); } },
  borrar() { db.del('sesion'); },
  // Un administrador que también maneja escoge el modo; se recuerda por persona
  get dosRoles() { return this.perfil?.rol === 'admin' && !!this.perfil.tambien_chofer; },
  get modoChofer() { return this.dosRoles && db.get('modo.' + this.perfil.id) === 'chofer'; },
  ponerModo(m) { db.set('modo.' + this.perfil.id, m); },
  get admin() { return this.perfil?.rol === 'admin' && !this.modoChofer; },
};

// Peticiones en camino: no se cierra la sesión a medio envío (ver cierre.js)
let enCamino = 0;
export const enviando = () => enCamino > 0;

let alSalir = () => {};
export function cuandoSeVence(fn) { alSalir = fn; }

export async function rpc(fn, body) {
  enCamino++;
  try { return await pedir(fn, body); } finally { enCamino--; }
}
async function pedir(fn, body) {
  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY },
      body: JSON.stringify(body),
    });
  } catch (e) {
    throw new Error('Sin conexión a Internet. Revise la señal e intente de nuevo.');
  }
  if (!res.ok) {
    let msg = 'El servidor no respondió bien (' + res.status + '). Intente de nuevo.';
    try { const j = await res.json(); if (j?.message) console.warn(j); } catch {}
    throw new Error(msg);
  }
  return res.json();
}

// Llama al router del servidor. Devuelve la respuesta si ok, o lanza un Error con el mensaje.
export async function api(action, datos = {}) {
  const r = await rpc('api', { p_token: sesion.token || '', p: { action, ...datos, ...(sesion.modoChofer ? { modo: 'chofer' } : {}) } });
  if (r && r.sesion === false) { sesion.borrar(); alSalir(r.error); throw new Error(r.error); }
  if (r && r.cambiar) { alSalir(null, true); throw new Error(r.error); }
  if (!r || !r.ok) throw new Error(r?.error || 'Ocurrió un error.');
  return r;
}
