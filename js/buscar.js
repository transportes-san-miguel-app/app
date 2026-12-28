// Buscadores: lista con caja de buscar (chofer y listas) y buscador de viajes con varias opciones (administrador).
import { api } from './api.js';
import { esc, modal, fechaCorta, ESTADOS } from './util.js';

// Sin tildes ni mayúsculas, conservando el largo del texto para poder resaltar
const llano = s => [...String(s ?? '')].map(c => c.normalize('NFD')[0].toLowerCase()).join('');
export function coincide(texto, busca) {
  const t = llano(texto);
  return llano(busca).split(/\s+/).filter(Boolean).every(p => t.includes(p));
}
export function resaltar(texto, busca) {
  const p = llano(busca).trim(), letras = [...String(texto ?? '')], i = p ? llano(texto).indexOf(p) : -1;
  if (i < 0) return esc(texto);
  const n = [...p].length;
  return esc(letras.slice(0, i).join('')) + '<u>' + esc(letras.slice(i, i + n).join('')) + '</u>' + esc(letras.slice(i + n).join(''));
}

// Lista con buscador fijo arriba.
// grupos: [{titulo, botones: true (cuadros grandes), items: [{id, txt, sub}]}]. Al buscar, cada opción sale una sola vez.
export function listaBuscable(caja, { grupos, valor, ph = 'Buscar…', alEscoger }) {
  caja.innerHTML = `<div class="buscador fijo"><span>🔍</span><input type="text" data-q placeholder="${esc(ph)}" aria-label="${esc(ph)}" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search">
    <button type="button" class="limpiar oculto" aria-label="Borrar lo escrito">×</button></div><div class="hallados"></div>`;
  const q = caja.querySelector('[data-q]'), sale = caja.querySelector('.hallados'), x = caja.querySelector('.limpiar');
  const es = i => String(i.id) === String(valor ?? '');
  const renglon = (i, b) => `<button type="button" class="item click ${es(i) ? 'elegido' : ''}" data-id="${esc(i.id)}"><span><span class="t">${resaltar(i.txt, b)}</span>${i.sub ? `<span class="s">${esc(i.sub)}</span>` : ''}</span>${es(i) ? '<b class="naranja">✓</b>' : ''}</button>`;
  const cuadro = i => `<button type="button" class="opcion baja ${es(i) ? 'elegida' : ''}" data-id="${esc(i.id)}"><b>${esc(i.txt)}</b></button>`;
  const pintar = () => {
    const b = q.value.trim();
    x.classList.toggle('oculto', !q.value);
    if (!b) {
      sale.innerHTML = grupos.filter(g => g.items.length).map(g => `${g.titulo ? `<div class="grupo">${esc(g.titulo)}</div>` : ''}
        ${g.botones ? `<div class="opciones-grandes dos">${g.items.map(cuadro).join('')}</div>` : g.items.map(i => renglon(i, '')).join('')}`).join('');
    } else {
      const vistos = new Set();
      const r = grupos.flatMap(g => g.items).filter(i => !vistos.has(String(i.id)) && vistos.add(String(i.id)) && coincide(i.txt, b));
      const pri = i => llano(i.txt).startsWith(llano(b)) ? 0 : 1;
      r.sort((m, n) => pri(m) - pri(n) || m.txt.localeCompare(n.txt, 'es'));
      sale.innerHTML = r.map(i => renglon(i, b)).join('') || `<div class="vacio">No aparece “${esc(b)}”.<br>Revise cómo lo escribió o avísele al administrador.</div>`;
    }
    sale.querySelectorAll('[data-id]').forEach(e => { e.onclick = () => alEscoger(e.dataset.id); });
  };
  q.oninput = pintar;
  x.onclick = () => { q.value = ''; pintar(); q.focus(); };
  pintar();
}

// La misma lista en un diálogo. Devuelve el id escogido, o null si se cierra.
export function escoger(titulo, opciones) {
  return new Promise(res => {
    let r = null;
    const m = modal(`<div class="fila entre" style="margin-bottom:10px"><h3 style="margin:0">${esc(titulo)}</h3><button type="button" class="btn chico" data-cerrar>Cerrar</button></div><div class="lista-dialogo"></div>`, { alCerrar: () => res(r) });
    m.el.classList.add('alto');
    listaBuscable(m.el.querySelector('.lista-dialogo'), { ...opciones, alEscoger: id => { r = id; m.cerrar(); } });
  });
}

// ===== Buscador de viajes =====
// f.q = [{t: tipo, v: valor, n: texto}]. Los tipos de número buscan en todas las fechas.
const TIPOS = { camiones: 'Camión', choferes: 'Chofer', clientes: 'Cliente', materiales: 'Material', rutas: 'Ruta', estados: 'Estado',
  boletas: 'Boleta', folios: 'Folio', nums_viaje: 'No. de viaje', facturas: 'Factura' };
const NUMEROS = ['boletas', 'folios', 'nums_viaje', 'facturas'];
const CAMPO = { camiones: 'camion_id', choferes: 'chofer_id', clientes: 'cliente_id', materiales: 'material_id', rutas: 'ruta_id', estados: 'estado' };

export const buscaNumero = f => (f.q || []).some(x => NUMEROS.includes(x.t));

// Lo que se manda al servidor
export function pedido(f) {
  const p = {};
  if (f.todas || buscaNumero(f)) p.todas = true;
  else { if (f.desde) p.desde = f.desde; if (f.hasta) p.hasta = f.hasta; }
  for (const x of f.q || []) (p[x.t] ||= []).push(String(x.v));
  return p;
}

function catalogo(d) {
  const de = (t, lista, nom = x => x.nombre) => lista.map(x => ({ t, v: String(x.id), n: nom(x), extra: x.placa || '' }));
  return [...de('clientes', d.clientes), ...de('camiones', d.camiones), ...de('choferes', d.usuarios.filter(u => u.rol === 'chofer')),
    ...de('materiales', d.materiales), ...de('rutas', d.rutas, r => `${r.origen} → ${r.cliente}`),
    ...Object.entries({ ...ESTADOS, por_cobrar: 'Por cobrar' }).map(([v, n]) => ({ t: 'estados', v, n, extra: '' }))];
}

// Pasa los filtros guardados con la versión anterior (uno de cada tipo) al formato nuevo
export function modernizar(f, d) {
  if (Array.isArray(f.q)) return f;
  const todo = catalogo(d);
  f.q = Object.entries(CAMPO).map(([t, k]) => f[k] ? todo.find(x => x.t === t && x.v === String(f[k])) : null).filter(Boolean).map(({ t, v, n }) => ({ t, v, n }));
  Object.values(CAMPO).forEach(k => delete f[k]);
  return f;
}

// Pinta la caja. Devuelve una función para darle los viajes que se ven, y así decir cuántos hay de cada opción.
export function buscadorViajes(caja, f, d, alCambiar) {
  const todo = catalogo(d);
  let viajes = [], turno = 0, espera = null, lista = [], marcado = -1;
  caja.innerHTML = `<div class="buscador grande"><span>🔍</span>${f.q.map((x, i) => `<button type="button" class="chip activo" data-quitar="${i}" title="Quitar">${esc(TIPOS[x.t])}: ${esc(x.n)} <b>×</b></button>`).join('')}
    <input type="text" data-q autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" aria-label="Buscar viajes" placeholder="${f.q.length ? 'Agregar otro…' : 'Cliente, chofer, camión, boleta, folio…'}"></div>
    <div class="sugeridos oculto"></div>`;
  const q = caja.querySelector('[data-q]'), sale = caja.querySelector('.sugeridos');
  const cerrar = () => { turno++; clearTimeout(espera); sale.classList.add('oculto'); lista = []; marcado = -1; };
  const elegir = x => {
    if (!f.q.some(y => y.t === x.t && y.v === x.v)) f.q.push({ t: x.t, v: x.v, n: x.n });
    alCambiar(true);
  };
  const cuantos = x => {
    if (f.q.length || !CAMPO[x.t]) return '';
    const n = viajes.filter(v => x.v === 'por_cobrar' ? ['aprobado', 'facturado'].includes(v.estado) : String(v[CAMPO[x.t]] ?? '') === x.v).length;
    return n === 1 ? '1 viaje' : n + ' viajes';
  };
  const pintar = (b, buscando) => {
    sale.classList.remove('oculto');
    sale.innerHTML = lista.map((x, i) => `<button type="button" class="${i === marcado ? 'marcado' : ''}" data-i="${i}"><small>${TIPOS[x.t]}</small><b>${resaltar(x.n, b)}</b><span>${esc(x.det ?? cuantos(x))}</span></button>`).join('')
      || `<div class="vacio" style="padding:18px">${buscando ? 'Buscando…' : `No aparece “${esc(b)}”.`}</div>`;
    sale.querySelectorAll('[data-i]').forEach(e => { e.onclick = () => elegir(lista[+e.dataset.i]); });
  };
  q.oninput = () => {
    const b = q.value.trim();
    if (!b) return cerrar();
    const mio = ++turno, pri = x => llano(x.n).startsWith(llano(b)) ? 0 : 1;
    const nombres = todo.filter(x => (coincide(x.n, b) || (x.extra && coincide(x.extra, b))) && !f.q.some(y => y.t === x.t && y.v === x.v))
      .sort((m, n) => pri(m) - pri(n)).slice(0, 12);
    const numero = /\d/.test(b) && b.length >= 2;
    lista = nombres; marcado = -1; pintar(b, numero);
    clearTimeout(espera);
    if (numero) espera = setTimeout(async () => {
      let h = [];
      try { h = (await api('viajes_buscar', { q: b })).hallados; } catch { /* sin señal: quedan los nombres */ }
      if (mio !== turno || !caja.isConnected) return;
      lista = [...h.map(x => ({ t: x.tipo, v: x.valor, n: x.valor, det: x.viajes > 1 ? `${x.viajes} viajes` : [fechaCorta(x.fecha), x.cliente, x.camion].filter(Boolean).join(' · ') })), ...nombres];
      pintar(b, false);
    }, 250);
  };
  q.onkeydown = e => {
    if (e.key === 'Escape') { q.value = ''; cerrar(); }
    else if (e.key === 'Enter') { e.preventDefault(); if (lista.length) elegir(lista[Math.max(0, marcado)]); }
    else if (e.key === 'Backspace' && !q.value && f.q.length) { f.q.pop(); alCambiar(true); }
    else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && lista.length) {
      e.preventDefault();
      marcado = (marcado + (e.key === 'ArrowDown' ? 1 : -1) + lista.length) % lista.length;
      pintar(q.value.trim(), false);
    }
  };
  caja.onfocusout = e => { if (!caja.contains(e.relatedTarget)) setTimeout(() => { if (!caja.contains(document.activeElement)) sale.classList.add('oculto'); }, 200); };
  q.onfocus = () => { if (q.value.trim()) q.oninput(); };
  caja.querySelectorAll('[data-quitar]').forEach(e => { e.onclick = () => { f.q.splice(+e.dataset.quitar, 1); alCambiar(false); }; });
  return vs => { viajes = vs; };
}
