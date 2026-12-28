// Catálogos guardados un rato en memoria para no pedirlos en cada pantalla.
import { api, sesion } from './api.js';
import { db } from './util.js';

let cat = null, catT = 0, adm = null, admT = 0;

export async function catalogos(forzar = false) {
  if (!forzar && cat && Date.now() - catT < 5 * 60 * 1000) return cat;
  try {
    cat = await api('catalogos'); catT = Date.now();
    db.set('catalogos', cat); // copia por si se va la señal
    // Si el administrador le cambió el camión, que se vea sin tener que volver a entrar
    if (cat.perfil && sesion.perfil) sesion.perfilNuevo({ ...sesion.perfil, ...cat.perfil });
  } catch (e) {
    const viejo = db.get('catalogos');
    if (viejo) return viejo;
    throw e;
  }
  return cat;
}

export async function datosAdmin(forzar = false) {
  if (!forzar && adm && Date.now() - admT < 60 * 1000) return adm;
  adm = await api('admin_datos'); admT = Date.now();
  return adm;
}

export function olvidar() { cat = null; adm = null; }

export const nombreRuta = r => r ? `${r.origen} → ${r.cliente}` : '';
