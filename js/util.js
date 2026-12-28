// Utilidades compartidas: guardado local, formatos, diálogos y fotos.

const PREFIJO = 'tsm.';
export const db = {
  get(k) { try { return JSON.parse(localStorage.getItem(PREFIJO + k)); } catch { return null; } },
  set(k, v) { localStorage.setItem(PREFIJO + k, JSON.stringify(v)); },
  del(k) { localStorage.removeItem(PREFIJO + k); },
};

// Lo que está a medias (viaje, corrección, diésel) se guarda por persona: en un teléfono compartido nadie ve lo de otro.
export const borrador = {
  clave: que => `borrador_${que}.${db.get('sesion')?.perfil?.id ?? 0}`,
  leer(que) { return db.get(this.clave(que)); },
  guardar(que, datos) {
    try { db.set(this.clave(que), datos); }
    catch { // teléfono sin espacio: se sigue, pero avisado
      if (!this.avisado) { this.avisado = true; toast('El teléfono no tiene espacio para guardar lo que lleva a medias. Envíelo antes de cerrar la app.', 'error'); }
    }
  },
  borrar(que) { db.del(this.clave(que)); },
  hayDe(id) { return ['viaje', 'corregir', 'diesel'].some(q => db.get(`borrador_${q}.${id}`)); },
};

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const nf0 = new Intl.NumberFormat('es-CR', { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat('es-CR', { maximumFractionDigits: 2 });
// Miles con punto, como se acostumbra (₡1.720.000)
const puntos = s => s.replace(/ | |\s/g, '.');
export function num(v, dec = 0) {
  if (v === null || v === undefined || v === '' || isNaN(v)) return '—';
  const s = (dec ? nf2 : nf0).format(Number(v));
  return puntos(s);
}
// Lee números escritos a la tica: 1.250.000 · 30,4 · 30.4 · 1250000
export function leerNumero(txt) {
  let v = String(txt ?? '').trim().replace(/[₡\s]/g, '');
  if (!v) return null;
  if (v.includes(',')) v = v.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(v)) v = v.replace(/\./g, '');
  const n = Number(v);
  return isNaN(n) ? null : n;
}
// Toneladas con coma: 32,85
export function toneladas(v) { return v === null || v === undefined || v === '' ? '' : String(Number(v)).replace('.', ','); }
// La hora guardada (14:05) como se lee aquí: 2:05 p. m.
export function horaBonita(h) {
  if (!h) return '';
  const [a, b] = h.split(':');
  return `${+a % 12 || 12}:${b} ${+a < 12 ? 'a. m.' : 'p. m.'}`;
}
// Aviso si litros × precio no da el monto (se perdona 1 % por redondeo)
export function avisoDiesel(litros, precio, monto) {
  if (!litros || !precio || !monto) return '';
  const da = litros * precio;
  return Math.abs(da - monto) <= Math.max(100, monto * 0.01) ? '' : `${num(litros, 2)} litros × ₡${num(precio, 2)} da ${colones(da)}, pero el monto dice ${colones(monto)}.`;
}
export const maneja = u => u.rol === 'chofer' || !!u.tambien_chofer; // choferes y dueños que también manejan
export const soloNumeros = t => String(t || '').replace(/\D/g, '');
export function colones(v) {
  if (v === null || v === undefined || isNaN(v)) return '—';
  const n = Math.round(Number(v));
  return (n < 0 ? '−₡' : '₡') + num(Math.abs(n));
}
export function millones(v) { return num(Number(v) / 1e6, 1).replace('.', ','); }

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'setiembre', 'octubre', 'noviembre', 'diciembre'];
const MESES_C = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Set', 'Oct', 'Nov', 'Dic'];
export const mesNombre = i => MESES[i];
export const mesCorto = i => MESES_C[i];

// Fechas en hora de Costa Rica, formato AAAA-MM-DD
export function hoy() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Costa_Rica' }).format(new Date());
}
export function iso(d) { return d.toISOString().slice(0, 10); }
export function sumarMeses(fechaIso, n) {
  const [y, m] = fechaIso.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return iso(d);
}
export function inicioMes(fechaIso) { return fechaIso.slice(0, 8) + '01'; }
export function finMes(fechaIso) {
  const [y, m] = fechaIso.split('-').map(Number);
  return iso(new Date(Date.UTC(y, m, 0)));
}
export function fechaCorta(f) {
  if (!f) return '';
  const [y, m, d] = String(f).slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}
export function fechaHora(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  return d.toLocaleString('es-CR', { timeZone: 'America/Costa_Rica', day: '2-digit', month: '2-digit', hour: 'numeric', minute: '2-digit' });
}

export const ESTADOS = {
  por_revisar: 'Por revisar', devuelto: 'Devuelto', aprobado: 'Aprobado', facturado: 'Facturado', pagado: 'Pagado',
};
export function badge(estado) {
  return `<span class="badge b-${esc(estado)}">${esc(ESTADOS[estado] || estado)}</span>`;
}

// ===== Avisos y diálogos =====
export function toast(msg, tipo = 'ok') {
  document.querySelectorAll('.toast').forEach(x => x.remove());
  const t = document.createElement('div');
  t.className = 'toast t-' + tipo;
  t.textContent = msg;
  document.body.appendChild(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, tipo === 'error' ? 4500 : 2600);
}

export function modal(html, { ancho = false, alCerrar } = {}) {
  const fondo = document.createElement('div');
  fondo.className = 'modal-fondo';
  fondo.innerHTML = `<div class="modal ${ancho ? 'ancho' : ''}" role="dialog">${html}</div>`;
  document.body.appendChild(fondo);
  document.body.classList.add('con-modal');
  const cerrar = () => {
    fondo.remove();
    if (!document.querySelector('.modal-fondo')) document.body.classList.remove('con-modal');
    alCerrar && alCerrar();
  };
  fondo.addEventListener('click', e => { if (e.target === fondo) cerrar(); });
  fondo.querySelectorAll('[data-cerrar]').forEach(b => b.addEventListener('click', cerrar));
  return { el: fondo.firstElementChild, cerrar };
}

export function aviso(msg, titulo = 'Aviso') {
  return new Promise(res => {
    const m = modal(`<h3>${esc(titulo)}</h3><p>${esc(msg)}</p><div class="acciones"><button class="btn primario" data-cerrar>Entendido</button></div>`,
      { alCerrar: res });
  });
}

export function confirmar(msg, { si = 'Sí', no = 'Cancelar', peligro = false } = {}) {
  return new Promise(res => {
    let r = false;
    const m = modal(`<p class="grande">${esc(msg)}</p><div class="acciones">
      <button class="btn" data-cerrar>${esc(no)}</button>
      <button class="btn ${peligro ? 'peligro' : 'primario'}" data-si>${esc(si)}</button></div>`, { alCerrar: () => res(r) });
    m.el.querySelector('[data-si]').onclick = () => { r = true; m.cerrar(); };
  });
}

// Formulario genérico en un diálogo.
// campos: [{k, label, tipo:'text'|'number'|'date'|'select'|'check'|'varios'|'textarea'|'password', opciones:[[valor,texto]], req, ayuda}]
export function formulario(titulo, campos, valores = {}, { guardar = 'Guardar', extra = '', borrar = null, alGuardar } = {}) {
  return new Promise(res => {
    let resultado = null;
    const filas = campos.map(c => {
      const v = valores[c.k] ?? c.def ?? '';
      const id = 'f_' + c.k;
      let ctrl;
      if (c.tipo === 'titulo') return `<div class="grupo titulo">${esc(c.label)}</div>`;
      if (c.tipo === 'select') {
        ctrl = `<select id="${id}" name="${c.k}">${c.vacio !== false ? `<option value="">${esc(c.vacio || '—')}</option>` : ''}
          ${c.opciones.map(([val, txt]) => `<option value="${esc(val)}" ${String(val) === String(v) ? 'selected' : ''}>${esc(txt)}</option>`).join('')}</select>`;
      } else if (c.tipo === 'check') {
        return `<label class="check"><input type="checkbox" id="${id}" name="${c.k}" ${v === true || v === undefined && c.def ? 'checked' : ''}> ${esc(c.label)}</label>`;
      } else if (c.tipo === 'varios') { // varias casillas; devuelve la lista de valores marcados
        const van = (v || []).map(String);
        return `<div class="campo"><span>${esc(c.label)}</span><div class="varios">${c.opciones.map(([val, txt]) => `<label class="check"><input type="checkbox" name="${c.k}" value="${esc(val)}" ${van.includes(String(val)) ? 'checked' : ''}> ${esc(txt)}</label>`).join('')}</div>${c.ayuda ? `<small>${esc(c.ayuda)}</small>` : ''}</div>`;
      } else if (c.tipo === 'textarea') {
        ctrl = `<textarea id="${id}" name="${c.k}" rows="2">${esc(v)}</textarea>`;
      } else {
        const t = c.tipo === 'number' ? 'text' : (c.tipo || 'text');
        const im = c.tipo === 'number' ? 'inputmode="decimal"' : '';
        ctrl = `<input id="${id}" name="${c.k}" type="${t}" ${im} value="${esc(v)}" ${c.tipo === 'password' ? 'autocomplete="new-password"' : 'autocomplete="off"'} placeholder="${esc(c.ph || '')}">`;
      }
      return `<label class="campo ${c.medio ? 'medio' : ''}" for="${id}"><span>${esc(c.label)}${c.req ? ' *' : ''}</span>${ctrl}${c.ayuda ? `<small>${esc(c.ayuda)}</small>` : ''}</label>`;
    }).join('');
    const m = modal(`<h3>${esc(titulo)}</h3><form class="form" novalidate>${extra}<div class="campos">${filas}</div>
      <div class="acciones">${borrar ? '<button type="button" class="btn peligro izq" data-borrar>Borrar</button>' : ''}
      <button type="button" class="btn" data-cerrar>Cancelar</button><button class="btn primario" type="submit">${esc(guardar)}</button></div></form>`,
      { alCerrar: () => res(resultado) });
    const form = m.el.querySelector('form');
    if (borrar) m.el.querySelector('[data-borrar]').onclick = async () => {
      if (await borrar()) { resultado = { _borrado: true }; m.cerrar(); }
    };
    form.onsubmit = async e => {
      e.preventDefault();
      const datos = {};
      for (const c of campos) {
        if (c.tipo === 'titulo') continue;
        const el = form.elements[c.k];
        if (c.tipo === 'varios') datos[c.k] = [...form.querySelectorAll(`[name="${c.k}"]:checked`)].map(x => x.value);
        else if (c.tipo === 'check') datos[c.k] = el.checked;
        else {
          let v = el.value.trim();
          if (c.tipo === 'number' && v) {
            const n = leerNumero(v);
            if (n === null) { toast('Número no válido: ' + c.label, 'error'); el.focus(); return; }
            v = String(n);
          }
          datos[c.k] = v === '' ? null : v;
        }
        if (c.req && (datos[c.k] === null || datos[c.k] === '')) { toast('Falta: ' + c.label, 'error'); el.focus(); return; }
      }
      const btn = form.querySelector('[type=submit]');
      if (alGuardar) {
        btn.disabled = true;
        try { const r = await alGuardar(datos); resultado = r ?? datos; m.cerrar(); }
        catch (err) { toast(err.message, 'error'); }
        finally { btn.disabled = false; }
      } else { resultado = datos; m.cerrar(); }
    };
    setTimeout(() => { const f = form.querySelector('input:not([type=checkbox]),select'); if (f && window.innerWidth > 800) f.focus(); }, 50);
  });
}

// ===== Fotos =====
// Pasa el archivo a un lienzo, sin pasar de "max" puntos por lado.
export function abrirFoto(file, max = 2000) {
  return new Promise((res, rej) => {
    const img = new Image();
    const url = typeof file === 'string' ? file : URL.createObjectURL(file);
    const soltar = () => { if (typeof file !== 'string') URL.revokeObjectURL(url); };
    img.onload = () => { const c = lienzo(img, img.width, img.height, max); soltar(); res(c); };
    img.onerror = () => { soltar(); rej(new Error('No se pudo abrir la foto. Pruebe con otra.')); };
    img.src = url;
  });
}
function lienzo(img, w, h, max, giro = 0) { // giro: cuartos de vuelta a la derecha
  const k = Math.min(1, max / Math.max(w, h));
  w = Math.round(w * k); h = Math.round(h * k);
  const c = document.createElement('canvas');
  c.width = giro % 2 ? h : w; c.height = giro % 2 ? w : h;
  const x = c.getContext('2d');
  x.translate(c.width / 2, c.height / 2); x.rotate(giro * Math.PI / 2);
  x.drawImage(img, -w / 2, -h / 2, w, h);
  return c;
}
// Reduce la foto a máximo 1400 px y JPEG para que suba rápido con poca señal.
export function fotoParaEnviar(c, giro = 0, max = 1400, calidad = 0.68) {
  return lienzo(c, c.width, c.height, max, giro).toDataURL('image/jpeg', calidad);
}

const cacheFotos = new Map();
export async function traerFoto(api, id) {
  if (!id) return null;
  if (cacheFotos.has(id)) return cacheFotos.get(id);
  const r = await api('foto', { id });
  cacheFotos.set(id, r.datos);
  if (cacheFotos.size > 30) cacheFotos.delete(cacheFotos.keys().next().value);
  return r.datos;
}

// Visor de foto: acercar y girar
export function verFoto(src) {
  let zoom = 1, giro = 0;
  const m = modal(`<div class="visor"><div class="visor-img"><img src="${esc(src)}" alt="Foto"></div>
    <div class="acciones"><button class="btn" data-z>Acercar</button><button class="btn" data-g>Girar</button><button class="btn primario" data-cerrar>Cerrar</button></div></div>`, { ancho: true });
  const img = m.el.querySelector('img');
  const ap = () => { img.style.transform = `rotate(${giro}deg) scale(${zoom})`; };
  m.el.querySelector('[data-z]').onclick = e => { zoom = zoom >= 3 ? 1 : zoom + 1; e.target.textContent = zoom >= 3 ? 'Alejar' : 'Acercar'; ap(); };
  m.el.querySelector('[data-g]').onclick = () => { giro = (giro + 90) % 360; ap(); };
}

export function cargando(el, msg = 'Cargando…') {
  el.innerHTML = `<div class="cargando"><div class="rueda"></div>${esc(msg)}</div>`;
}
export function error(el, e) {
  el.innerHTML = `<div class="vacio">⚠ ${esc(e.message || e)}<br><button class="btn" onclick="location.reload()">Reintentar</button></div>`;
}

export function opciones(lista, txt = x => x.nombre) { return lista.map(x => [x.id, txt(x)]); }
