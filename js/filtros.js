// Barra de filtros compartida (tablero y viajes): fechas, camión, chofer, cliente, material, ruta y pago.
import { esc, db, hoy, inicioMes, finMes, sumarMeses, toast, formulario } from './util.js';

export function filtroInicial(clave) {
  const f = db.get(clave);
  if (f && f.desde) return f;
  const h = hoy();
  return { desde: inicioMes(h), hasta: h };
}

const ETQ_PAGO = { '': 'Pago: todos', por_cobrar: 'Por cobrar', aprobado: 'Aprobado', facturado: 'Facturado', pagado: 'Pagado' };

export function barraFiltros(cont, f, d, alCambiar, { clave, estados = false } = {}) {
  const sel = (k, txt, lista, nom = x => x.nombre) =>
    `<select data-k="${k}"><option value="">${esc(txt)}</option>${lista.map(x => `<option value="${x.id}" ${String(f[k] ?? '') === String(x.id) ? 'selected' : ''}>${esc(nom(x))}</option>`).join('')}</select>`;
  const choferes = d.usuarios.filter(u => u.rol === 'chofer');
  const guardados = db.get('filtros_guardados_' + clave) || [];
  const abiertos = ['camion_id', 'chofer_id', 'cliente_id', 'material_id', 'ruta_id', 'pago', 'estado'].some(k => f[k]);
  cont.innerHTML = `<div class="filtros">
      <input type="date" class="entrada-fecha" data-k="desde" value="${esc(f.desde)}" aria-label="Desde">
      <input type="date" class="entrada-fecha" data-k="hasta" value="${esc(f.hasta)}" aria-label="Hasta">
      <button class="chip" data-r="mes">Este mes</button><button class="chip" data-r="pasado">Mes pasado</button><button class="chip" data-r="anio">Este año</button>
      <button class="chip ${abiertos ? 'activo' : ''}" data-mas>+ Camión, chofer, cliente, material, ruta${estados ? ', estado' : ', pago'}</button>
      <button class="chip" data-guardar>★ Guardar filtro</button>
    </div>
    <div class="filtros ${abiertos ? '' : 'oculto'}" data-extra>
      ${sel('camion_id', 'Camión: todos', d.camiones)}
      ${sel('chofer_id', 'Chofer: todos', choferes)}
      ${sel('cliente_id', 'Cliente: todos', d.clientes)}
      ${sel('material_id', 'Material: todos', d.materiales)}
      ${sel('ruta_id', 'Ruta: todas', d.rutas, r => `${r.origen} → ${r.cliente}`)}
      ${estados
        ? `<select data-k="estado"><option value="">Estado: todos</option>${[['por_revisar', 'Por revisar'], ['devuelto', 'Devuelto'], ['aprobado', 'Aprobado'], ['facturado', 'Facturado'], ['pagado', 'Pagado'], ['por_cobrar', 'Por cobrar']].map(([v, t]) => `<option value="${v}" ${f.estado === v ? 'selected' : ''}>${t}</option>`).join('')}</select>`
        : `<select data-k="pago">${Object.entries(ETQ_PAGO).map(([v, t]) => `<option value="${v}" ${(f.pago || '') === v ? 'selected' : ''}>${t}</option>`).join('')}</select>`}
      <button class="chip" data-limpiar>Quitar filtros</button>
    </div>
    ${guardados.length ? `<div class="filtros">${guardados.map((g, i) => `<span class="chip" data-g="${i}">★ ${esc(g.nombre)} <b data-borrar-g="${i}" title="Borrar" style="margin-left:4px">×</b></span>`).join('')}</div>` : ''}`;

  const cambiar = () => { db.set(clave, f); alCambiar(); };
  cont.querySelectorAll('[data-k]').forEach(i => i.onchange = () => { f[i.dataset.k] = i.value || null; cambiar(); });
  cont.querySelectorAll('[data-r]').forEach(b => b.onclick = () => {
    const h = hoy();
    if (b.dataset.r === 'mes') { f.desde = inicioMes(h); f.hasta = h; }
    if (b.dataset.r === 'pasado') { const m = sumarMeses(h, -1); f.desde = m; f.hasta = finMes(m); }
    if (b.dataset.r === 'anio') { f.desde = h.slice(0, 4) + '-01-01'; f.hasta = h; }
    cambiar();
  });
  cont.querySelector('[data-mas]').onclick = () => cont.querySelector('[data-extra]').classList.toggle('oculto');
  cont.querySelector('[data-limpiar]').onclick = () => {
    ['camion_id', 'chofer_id', 'cliente_id', 'material_id', 'ruta_id', 'pago', 'estado'].forEach(k => delete f[k]); cambiar();
  };
  cont.querySelector('[data-guardar]').onclick = async () => {
    const r = await formulario('Guardar filtro', [{ k: 'nombre', label: 'Nombre del filtro', ph: 'Ej.: CEMPRO por cobrar', req: true }]);
    if (!r) return;
    const nombre = r.nombre;
    const g = db.get('filtros_guardados_' + clave) || [];
    const copia = { ...f }; delete copia.desde; delete copia.hasta;
    g.push({ nombre: nombre.trim().slice(0, 30), filtro: copia, desde: f.desde, hasta: f.hasta });
    db.set('filtros_guardados_' + clave, g);
    toast('Filtro guardado'); alCambiar();
  };
  cont.querySelectorAll('[data-g]').forEach(c => c.onclick = e => {
    const i = +c.dataset.g;
    if (e.target.dataset.borrarG !== undefined) {
      const g = db.get('filtros_guardados_' + clave) || []; g.splice(i, 1); db.set('filtros_guardados_' + clave, g); alCambiar(); return;
    }
    const g = (db.get('filtros_guardados_' + clave) || [])[i];
    ['camion_id', 'chofer_id', 'cliente_id', 'material_id', 'ruta_id', 'pago', 'estado'].forEach(k => delete f[k]);
    Object.assign(f, g.filtro, { desde: g.desde, hasta: g.hasta });
    cambiar();
  });
}

// Quita vacíos para mandar al servidor
export function limpio(f) {
  const o = {};
  for (const [k, v] of Object.entries(f)) if (v !== null && v !== '' && v !== undefined) o[k] = v;
  return o;
}
