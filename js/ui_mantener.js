// Mantenimientos del administrador: chofer de cada camión, avisos de licencia, km y tarifas en lista, historial.
import { api, sesion } from './api.js';
import { esc, num, colones, fechaCorta, hoy, leerNumero, modal, toast, horaBonita, toneladas, borrador, maneja, ESTADOS } from './util.js';
import { datosAdmin, olvidar } from './datos.js';
import { coincide } from './buscar.js';

// ===== Licencias =====
const DIAS_AVISO = 30;
const diasPara = f => Math.round((new Date(f) - new Date(hoy())) / 864e5);
export function estadoLicencia(u) {
  if (!u.licencia_vence) return '';
  const d = diasPara(u.licencia_vence);
  return d < 0 ? 'vencida' : d <= DIAS_AVISO ? 'pronto' : 'bien';
}
export function textoLicencia(u) {
  const tipo = u.licencia_tipo ? ' ' + esc(u.licencia_tipo) : '', f = fechaCorta(u.licencia_vence), e = estadoLicencia(u);
  if (!e) return tipo ? `<div class="suave chico">Licencia${tipo}</div>` : '';
  if (e === 'vencida') return `<div class="rojo chico">⚠ Licencia${tipo} vencida el ${f}</div>`;
  const d = diasPara(u.licencia_vence);
  if (e === 'pronto') return `<div class="amarillo chico">Licencia${tipo} vence ${d === 0 ? 'hoy' : d === 1 ? 'mañana' : `en ${d} días`} · ${f}</div>`;
  return `<div class="suave chico">Licencia${tipo} · vence ${f}</div>`;
}
export function avisoLicencias(usuarios) {
  const n = e => usuarios.filter(u => u.activo && estadoLicencia(u) === e).length, v = n('vencida'), p = n('pronto');
  const partes = [v ? `${v} ${v === 1 ? 'licencia vencida' : 'licencias vencidas'}` : '', p ? (v ? `${p} por vencer` : `${p} ${p === 1 ? 'licencia' : 'licencias'} por vencer`) : ''].filter(Boolean);
  return partes.length ? `<div class="aviso-banda">${partes.join(' y ')}</div>` : '';
}

// ===== Cambiar el chofer de un camión. Devuelve true si se guardó =====
export function cambiarChofer(camion, d) {
  return new Promise(res => {
    const activos = d.usuarios.filter(u => u.activo && maneja(u));
    const actuales = d.usuarios.filter(u => u.activo && u.camion_id === camion.id), otros = activos.filter(u => u.camion_id !== camion.id);
    const nombres = l => l.map(u => u.nombre).join(' y ');
    let nuevo, antes = 'sin', listo = false; // nuevo: chofer, null = dejar sin chofer, undefined = no ha escogido
    const m = modal(`<h3>${esc(camion.nombre)}</h3><p class="suave chico">${actuales.length ? `Hoy lo maneja ${esc(nombres(actuales))}` : 'Hoy no tiene chofer'}</p>
      <div class="grupo" style="margin-top:6px">¿Quién lo va a manejar?</div>
      ${otros.length > 6 ? '<div class="buscador"><span>🔍</span><input type="text" id="busca" autocomplete="off" aria-label="Buscar chofer" placeholder="Buscar chofer…"></div>' : ''}
      <div class="lista-choferes" id="quien"></div><div id="antes"></div>
      <div class="acciones"><button class="btn" data-cerrar>Cancelar</button><button class="btn primario" id="guardar" disabled>Guardar cambio</button></div>`, { alCerrar: () => res(listo) });
    const $ = s => m.el.querySelector(s);
    const opcion = (dato, valor, t, s, si) => `<button type="button" class="item click ${si ? 'elegido' : ''}" data-${dato}="${valor}" aria-pressed="${si}"><span><span class="t">${esc(t)}</span><span class="s">${esc(s)}</span></span><span class="${si ? 'naranja' : 'suave'}">${si ? '●' : '○'}</span></button>`;
    function pintarQuien() {
      const q = $('#busca')?.value.trim() || '';
      const lista = otros.filter(u => coincide(u.nombre, q));
      $('#quien').innerHTML = lista.map(u => opcion('u', u.id, u.nombre, u.camion ? `Hoy en ${u.camion}` : 'Sin camión', nuevo?.id === u.id)).join('')
        + (actuales.length && !q ? opcion('u', '', 'Dejarlo sin chofer', `${nombres(actuales)} ${actuales.length > 1 ? 'quedan' : 'queda'} sin camión`, nuevo === null) : '')
        || `<div class="vacio">${q ? `No aparece “${esc(q)}”.` : 'No hay más choferes activos. Agréguelos en Más › Choferes y usuarios.'}</div>`;
      $('#quien').querySelectorAll('[data-u]').forEach(b => { b.onclick = () => {
        nuevo = b.dataset.u ? otros.find(u => u.id === +b.dataset.u) : null;
        antes = nuevo?.camion_id ? 'cambio' : 'sin';
        const arriba = $('#quien').scrollTop; pintarQuien(); $('#quien').scrollTop = arriba; pintarAntes();
      }; });
    }
    function pintarAntes() {
      $('#guardar').disabled = nuevo === undefined;
      const varios = actuales.length > 1;
      $('#antes').innerHTML = !nuevo || !actuales.length ? '' : `<div class="grupo">¿Y ${esc(nombres(actuales))}?</div>`
        + (nuevo.camion_id ? opcion('a', 'cambio', `${varios ? 'Pasan' : 'Pasa'} al ${nuevo.camion}`, 'Se cambian entre ellos', antes === 'cambio') : '')
        + opcion('a', 'sin', `${varios ? 'Quedan' : 'Queda'} sin camión`, `${varios ? 'Escogen' : 'Escoge'} el camión al enviar`, antes === 'sin')
        + opcion('a', 'siguen', varios ? 'Siguen todos en este' : 'Siguen los dos en este', nombres([nuevo, ...actuales]), antes === 'siguen');
      $('#antes').querySelectorAll('[data-a]').forEach(b => { b.onclick = () => { antes = b.dataset.a; pintarAntes(); }; });
    }
    if ($('#busca')) $('#busca').oninput = pintarQuien;
    $('#guardar').onclick = async e => {
      e.target.disabled = true;
      try {
        await api('camion_chofer', { camion_id: camion.id, chofer_id: nuevo?.id ?? null, anteriores: nuevo ? antes : 'sin' });
        olvidar(); listo = true; toast('Chofer cambiado'); m.cerrar();
      } catch (err) { toast(err.message, 'error'); e.target.disabled = false; }
    };
    pintarQuien();
  });
}

// ===== Km y tarifas de todas las rutas en una sola lista =====
export async function tarifas(el) {
  const d = await datosAdmin(true);
  const activos = new Set(d.clientes.filter(c => c.activo).map(c => c.id));
  const rutas = d.rutas.filter(r => r.activo && activos.has(r.cliente_id));
  const cambios = new Map(borrador.leer('tarifas') || []); // id → { km, tarifa } como se escribió; lo que no se guardó sigue aquí al volver
  const valor = (r, k) => cambios.get(r.id)?.[k] ?? (Number(r[k]) ? num(r[k], 2) : '');
  const distinto = (r, k) => { const t = cambios.get(r.id)?.[k]; return t !== undefined && (t.trim() ? leerNumero(t) : 0) !== Number(r[k]); };
  const cambiadas = () => rutas.filter(r => distinto(r, 'km') || distinto(r, 'tarifa'));
  const faltan = rutas.filter(r => !Number(r.km)).length;
  el.innerHTML = `<div style="max-width:640px"><a href="#/mas" class="suave" style="text-decoration:none">‹ Más</a>
    <h1 style="margin-top:6px">Km y tarifas</h1>
    ${faltan ? `<p class="amarillo chico">${faltan === 1 ? 'A 1 ruta le faltan' : `A ${faltan} rutas les faltan`} los km.</p>` : ''}
    <div class="buscador"><span>🔍</span><input type="text" id="busca" autocomplete="off" aria-label="Buscar" placeholder="Buscar cliente o lugar…"></div>
    <div id="lista"></div>
    <p class="suave chico">La tarifa nueva vale para los viajes que entren desde ahora. Los viajes viejos no cambian.</p>
    <button class="btn primario grande ancho guardar-abajo" id="guardar" disabled>Guardar cambios</button></div>`;
  const boton = el.querySelector('#guardar');
  const marcar = (i, r) => {
    const k = i.dataset.k; i.classList.toggle('cambio', distinto(r, k)); i.classList.toggle('sin', !i.value.trim());
    const n = cambiadas().length; boton.disabled = !n; boton.textContent = n ? `Guardar ${n} ${n === 1 ? 'cambio' : 'cambios'}` : 'Guardar cambios';
  };
  function pintar() {
    const q = el.querySelector('#busca').value.trim(), grupos = {};
    rutas.filter(r => coincide(`${r.cliente} ${r.origen}`, q)).forEach(r => { (grupos[r.cliente] ||= []).push(r); });
    const casilla = (r, k, t) => `<input type="text" inputmode="decimal" autocomplete="off" data-r="${r.id}" data-k="${k}" value="${esc(valor(r, k))}" placeholder="Falta" aria-label="${t} de ${esc(r.origen)} a ${esc(r.cliente)}">`;
    const caja = el.querySelector('#lista');
    caja.innerHTML = Object.entries(grupos).map(([c, rs]) => `<div class="grupo">${esc(c)}</div><div class="tarifa suave chico"><span>Sale de</span><span>Km</span><span>Tarifa ₡</span></div>
      ${rs.map(r => `<div class="tarifa"><span>${esc(r.origen)}</span>${casilla(r, 'km', 'Km')}${casilla(r, 'tarifa', 'Tarifa')}</div>`).join('')}`).join('')
      || `<div class="tarjeta"><div class="vacio">${q ? `No aparece “${esc(q)}”.` : 'Todavía no hay rutas.'}</div></div>`;
    caja.querySelectorAll('input').forEach(i => {
      const r = rutas.find(x => x.id === +i.dataset.r);
      marcar(i, r);
      i.oninput = () => { cambios.set(r.id, { ...cambios.get(r.id), [i.dataset.k]: i.value }); borrador.guardar('tarifas', [...cambios]); marcar(i, r); };
    });
  }
  el.querySelector('#busca').oninput = pintar;
  boton.onclick = async () => {
    const envio = [];
    for (const r of cambiadas()) {
      const x = { id: r.id };
      for (const k of ['km', 'tarifa']) {
        const t = cambios.get(r.id)[k], n = t === undefined ? Number(r[k]) : t.trim() ? leerNumero(t) : 0;
        if (n === null || n < 0) return toast(`Revise ${k === 'km' ? 'los km' : 'la tarifa'} de ${r.origen} → ${r.cliente}`, 'error');
        x[k] = n;
      }
      envio.push(x);
    }
    boton.disabled = true;
    try {
      const x = await api('rutas_guardar', { rutas: envio });
      borrador.borrar('tarifas'); olvidar(); toast(x.n === 1 ? '1 ruta guardada' : `${x.n} rutas guardadas`); await tarifas(el);
    } catch (e) { toast(e.message, 'error'); boton.disabled = false; }
  };
  pintar();
}

// ===== Historial de cambios (solo el administrador principal) =====
const CAMPOS = { nombre: 'Nombre', usuario: 'Usuario', rol: 'Rol', principal: 'Ve el historial', tambien_chofer: 'También es chofer', camion_id: 'Camión', cedula: 'Cédula', telefono: 'Teléfono', licencia_tipo: 'Tipo de licencia',
  licencia_vence: 'Licencia vence', placa: 'Placa', marca: 'Marca', anio: 'Año', odometro: 'Odómetro', aceite_cada_km: 'Aceite cada (km)', costo_km: 'Costo por km', rendimiento_ref: 'Rendimiento normal',
  origen: 'Sale de', cliente_id: 'Cliente', chofer_id: 'Chofer', ruta_id: 'Ruta', material_id: 'Material', fecha: 'Fecha', estado: 'Estado', km: 'Km', tarifa: 'Tarifa', guia: 'Boleta', folio: 'Folio',
  num_viaje: 'No. de viaje', hora: 'Hora', toneladas: 'Peso (t)', factura: 'Factura', litros: 'Litros', precio_litro: 'Precio por litro', monto: 'Monto', estacion: 'Estación', tipo: 'Tipo', descripcion: 'Detalle',
  costo: 'Costo', entrega_id: 'Se entrega en', materiales: 'Materiales', da_folio: 'Da folio', notas: 'Notas', nota: 'Nota', activo: 'Activo', clave: 'Contraseña' };
const PALABRAS = { ...ESTADOS, admin: 'Administrador', chofer: 'Chofer', aceite: 'Cambio de aceite', llantas: 'Llantas', servicio: 'Servicio', reparacion: 'Reparación', salario: 'Salario', peaje: 'Peajes', seguro: 'Seguro', marchamo: 'Marchamo / RTV', otro: 'Otro' };
function bonito(k, v) {
  if (v === null || v === undefined) return 'vacío';
  if (['tarifa', 'monto', 'costo', 'costo_km', 'precio_litro'].includes(k)) return colones(v);
  if (['km', 'odometro', 'litros', 'aceite_cada_km', 'rendimiento_ref'].includes(k)) return num(v, 2);
  if (k === 'fecha' || k === 'licencia_vence') return fechaCorta(v);
  if (k === 'hora') return horaBonita(v);
  if (k === 'toneladas') return toneladas(v);
  if (['estado', 'rol', 'tipo'].includes(k)) return PALABRAS[v] || v;
  return v;
}
function cuando(ts) {
  const f = new Date(ts), dia = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Costa_Rica' }).format(f), d = diasPara(dia);
  const hora = horaBonita(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Costa_Rica', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(f));
  return `${d === 0 ? 'hoy' : d === -1 ? 'ayer' : fechaCorta(dia)} ${hora}`;
}
export async function historial(el) {
  if (!sesion.perfil.principal) { location.hash = '#/mas'; return; }
  el.innerHTML = `<div style="max-width:760px"><a href="#/mas" class="suave" style="text-decoration:none">‹ Más</a>
    <h1 style="margin-top:6px">Historial de cambios</h1>
    <div class="buscador"><span>🔍</span><input type="text" id="busca" autocomplete="off" aria-label="Buscar" placeholder="Persona, camión, boleta…"></div>
    <div id="lista"></div><button class="btn ancho oculto" id="mas" style="margin-top:12px">Ver más</button></div>`;
  const caja = el.querySelector('#lista'), mas = el.querySelector('#mas');
  let turno = 0, ultimo = null, espera;
  const linea = c => `<div class="item"><div class="cambio-dato"><div class="t">${esc(c.titulo)}</div>
    ${c.accion === 'cambio' ? c.detalle.map(x => `<div>${esc(CAMPOS[x.campo] || x.campo)}: ${x.campo === 'clave' ? '<b>cambiada</b>' : `<s>${esc(bonito(x.campo, x.antes))}</s> → <b>${esc(bonito(x.campo, x.ahora))}</b>`}</div>`).join('')
      : `<div><span class="${c.accion === 'nuevo' ? 'verde' : 'rojo'}">${c.accion === 'nuevo' ? 'Agregado' : 'Borrado'}</span>${c.detalle.map(x => ` · ${esc(CAMPOS[x.campo] || x.campo)}: ${esc(bonito(x.campo, x.antes ?? x.ahora))}`).join('')}</div>`}
    <div class="s">${esc(c.quien)} · ${cuando(c.momento)}</div></div></div>`;
  async function cargar(seguir) {
    const mio = ++turno, q = el.querySelector('#busca').value.trim();
    const r = await api('historial', { q, antes_de: seguir ? ultimo : null });
    if (mio !== turno) return;
    const html = r.cambios.map(linea).join('');
    if (seguir) caja.insertAdjacentHTML('beforeend', html);
    else caja.innerHTML = html || `<div class="tarjeta"><div class="vacio">${q ? `No aparece “${esc(q)}”.` : 'Todavía no hay cambios.'}</div></div>`;
    ultimo = r.cambios.at(-1)?.id ?? ultimo;
    mas.classList.toggle('oculto', r.cambios.length < 50);
  }
  el.querySelector('#busca').oninput = () => { clearTimeout(espera); espera = setTimeout(() => cargar().catch(e => toast(e.message, 'error')), 300); };
  mas.onclick = () => cargar(true).catch(e => toast(e.message, 'error'));
  await cargar();
}
