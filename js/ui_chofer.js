// Pantallas del chofer: nuevo viaje paso a paso, diésel, mis viajes y mi camión. Sin precios.
import { api, sesion } from './api.js';
import { esc, borrador, toast, num, fechaCorta, badge, abrirFoto, fotoParaEnviar, traerFoto, verFoto, leerNumero, confirmar, toneladas, avisoDiesel, hoy, soloNumeros } from './util.js';
import { catalogos } from './datos.js';
import { leerFoto, prepararLector, sePuedeLeer, yaDescargado, PESO_MB } from './lector.js';
import { listaBuscable, escoger } from './buscar.js';
import { entenderTicket, numeroBoleta, aToneladas, leerHora } from './boleta.js';

const vacio = () => ({ id: null, modo: null, fotos: [], leidas: false, camion_id: null, cliente_id: null, ruta_id: null, material_id: null, entrega_id: null,
  guia: '', folio: '', num_viaje: '', hora: '', horaAuto: true, toneladas: '', placa_ticket: null, fecha_ticket: null, leido: {} });

const horaAhora = () => new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Costa_Rica', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());

const entradaFoto = (id, camara, varias = false) => `<input type="file" accept="image/*" ${camara ? 'capture="environment"' : ''} ${varias ? 'multiple' : ''} id="${id}" hidden>`;

// Banda para seguir con lo que quedó a medias (o botarlo)
const bandaBorrador = que => `<div class="aviso-banda bien fila entre">✓ Recuperamos su ${que} a medias<button type="button" class="btn chico" id="botar">Empezar de cero</button></div>`;

// ===== Nuevo viaje =====
export async function nuevoViaje(el, params) {
  const cat = await catalogos();
  const p = sesion.perfil;
  const fijo = p.camion_id && cat.camiones.find(c => c.id === p.camion_id);
  const unSolo = cat.camiones.length === 1 ? cat.camiones[0] : null;
  let b = { ...vacio(), ...(borrador.leer('viaje') || {}) };
  if (!Array.isArray(b.fotos)) b.fotos = [];
  delete b.foto;
  b.hora = leerHora(b.hora) || ''; // borradores de la versión anterior
  if (!b.hora) b.horaAuto = true;

  if (params[0]) { // corregir un viaje devuelto
    const r = await api('mis_viajes');
    const v = r.viajes.find(x => String(x.id) === params[0] && x.estado === 'devuelto');
    if (!v) { location.hash = '#/misviajes'; return; }
    b = { ...vacio(), id: v.id, nota: v.nota, previas: [v.foto_id, v.foto2_id].filter(Boolean), camion_id: v.camion_id, ruta_id: v.ruta_id, material_id: v.material_id,
      guia: v.guia || '', folio: v.folio || '', num_viaje: v.num_viaje || '', hora: v.hora || '', horaAuto: false, fecha: v.fecha, entrega_id: v.entrega_id, toneladas: toneladas(v.toneladas),
      placa_ticket: v.placa_ticket, fecha_ticket: v.fecha_ticket };
    (v.leidos || '').split(',').filter(Boolean).forEach(k => { b.leido[k] = b[k]; });
    const c = borrador.leer('corregir');
    if (c?.id === v.id) b = { ...b, ...c, nota: b.nota, previas: b.previas };
  } else if (b.id) b = vacio();
  let recuperado = !!b.paso;

  if (fijo || unSolo) b.camion_id = (fijo || unSolo).id;
  const ruta = () => cat.rutas.find(r => r.id === b.ruta_id);
  if (ruta()) b.cliente_id = ruta().cliente_id; else b.ruta_id = null;
  const cliente = () => cat.clientes.find(c => c.id === b.cliente_id);
  const rutasDe = id => cat.rutas.filter(r => r.cliente_id === id);
  if (!rutasDe(b.cliente_id).length) b.cliente_id = null;
  const usados = cat.usados || [];

  const originales = []; // fotos grandes en memoria, solo para leer
  // La Boleta Cliente se pide solo si ese cliente da folio, o si la foto ya trajo esos datos
  const pideFolio = () => !!cliente()?.da_folio;
  const conBoletaCliente = () => pideFolio() || b.leido.folio !== undefined || b.leido.toneladas !== undefined;
  const pasos = () => ['modo', ...(b.modo === 'mano' || b.modo === 'previas' ? [] : ['fotos']), 'cliente', ...(rutasDe(b.cliente_id).length > 1 ? ['sale'] : []),
    ...(conBoletaCliente() ? ['boleta'] : []), 'interna'];
  let paso = 0, turno = 0, intento = false; // turno: cancela una lectura si el chofer se devuelve · intento: ya quiso seguir, se marca en rojo lo que falta
  const caja = b.id ? 'corregir' : 'viaje';
  const guardar = () => { if (el.isConnected && b.modo) borrador.guardar(caja, b); };
  const ir = nombre => { paso = Math.max(0, pasos().indexOf(nombre)); intento = false; pintar(); window.scrollTo(0, 0); };
  const mover = n => { recuperado = false; ir(pasos()[paso + n]); };

  const camion = () => cat.camiones.find(c => c.id === b.camion_id);
  const placaDistinta = () => b.placa_ticket && soloNumeros(camion()?.placa) && b.placa_ticket !== soloNumeros(camion().placa);
  const sinCambio = k => b.leido[k] !== undefined && String(b[k]).trim() === String(b.leido[k]);

  async function agregar(archivos) {
    const lista = [...archivos].slice(0, 2 - b.fotos.length);
    if (archivos.length > lista.length) toast('Son máximo 2 fotos por viaje', 'error');
    for (const f of lista) {
      try { const c = await abrirFoto(f); originales[b.fotos.length] = c; b.fotos.push(fotoParaEnviar(c)); b.leidas = false; }
      catch (e) { toast(e.message, 'error'); }
    }
    guardar();
  }

  const casilla = (k, rotulo, ej, modo = 'numeric', clase = '') => {
    const marca = b.leido[k] === undefined ? '' : !sinCambio(k) ? '' : b.revisar?.includes(k) ? '<em class="amarillo">revise</em>' : '<em class="verde">✓ leído</em>';
    return `<label class="campo ${clase}" data-caja="${k}"><span class="rotulo">${rotulo}<i data-marca="${k}">${marca}</i></span>
      <input type="text" inputmode="${modo}" autocomplete="off" data-c="${k}" value="${esc(b[k])}" placeholder="Ej.: ${ej}"></label>`;
  };

  const vistas = {
    modo: () => `<div class="pregunta">¿Cómo quiere registrar el viaje?</div>
      ${b.previas?.length ? `<button class="btn ancho modo primario" id="previas"><b>Dejar las fotos que ya mandó</b><small>Solo corregir los datos</small></button>` : ''}
      <label class="btn ancho modo ${b.previas?.length ? '' : 'primario'}">${entradaFoto('camara', true)}<b>📷 Tomar fotos</b><small>Abre la cámara</small></label>
      <label class="btn ancho modo">${entradaFoto('galeria', false, true)}<b>🖼️ Subir fotos</b><small>Desde la galería o los archivos</small></label>
      <button class="btn ancho modo" id="mano"><b>✏️ Llenar a mano</b><small>Sin leer fotos</small></button>
      <div id="lector"></div>`,
    fotos: () => `<div class="pregunta">Fotos del viaje</div>
      <p class="suave">Puede poner 1 o 2 fotos: los papeles por aparte o los dos en una sola. De cerca se lee mejor.</p>
      ${b.fotos.map((f, i) => `<div class="foto-lista"><img src="${esc(f)}" alt="Foto ${i + 1}" data-ver="${i}"><div class="fila entre"><b>Foto ${i + 1} <span class="verde">✓</span></b><button class="btn chico" data-quitar="${i}">Quitar</button></div></div>`).join('')}
      ${b.fotos.length < 2 ? `<div class="dos-botones"><label class="btn grande">${entradaFoto('camara', true)}📷 ${b.fotos.length ? 'Tomar otra' : 'Tomar foto'}</label>
        <label class="btn grande">${entradaFoto('galeria', false, true)}🖼️ ${b.fotos.length ? 'Subir otra' : 'Subir foto'}</label></div>` : ''}`,
    cliente: () => '<div class="pregunta">¿Para cuál cliente?</div><div id="escoger"></div>',
    sale: () => '<div class="pregunta">¿De dónde sale?</div><div id="escoger"></div>',
    boleta: () => `${avisoPlaca()}<div class="fila entre sin-corte"><div class="pregunta">Boleta Cliente</div>${botonFoto()}</div>
      <div class="campos juntos">${casilla('folio', 'Folio', '60040000', 'text')}${casilla('toneladas', 'Peso neto', '32850', 'decimal')}<div class="campo suave chico" id="peso"></div>
        <div class="campo" data-caja="material_id"><span class="rotulo">Material<i data-marca="material_id">${b.materialLeido && b.material_id === b.materialLeido ? '<em class="verde">✓ leído</em>' : ''}</i></span>
          <button type="button" class="entrada lista" data-escoger="material_id">${valorMaterial()}</button></div></div>`,
    interna: () => `${conBoletaCliente() ? '' : avisoPlaca()}<div class="fila entre sin-corte"><div class="pregunta">Boleta interna</div>${botonFoto()}</div>
      <div class="hoja">
        ${renglon('guia', 'No. de boleta', `<input type="text" inputmode="numeric" autocomplete="off" data-c="guia" value="${esc(b.guia)}" placeholder="Número rojo">`, b.leido.guia !== undefined && sinCambio('guia') ? '<em class="amarillo">revise</em>' : '')}
        ${renglon('cliente_id', 'Cliente', `<button type="button" data-ir="cliente">${esc(cliente()?.nombre || '')}</button>`)}
        ${renglon('chofer', 'Chofer', `<b>${esc(p.nombre)}</b>`)}
        ${renglon('camion_id', 'Camión', fijo || unSolo ? `<b>${esc(camion()?.nombre || '')}</b>` : `<button type="button" data-escoger="camion_id">${camion() ? esc(camion().nombre) : '<i class="ej">Escoja el camión</i>'}</button>`)}
        ${renglon('num_viaje', 'No. de viaje', `<input type="text" inputmode="numeric" autocomplete="off" data-c="num_viaje" value="${esc(b.num_viaje)}" placeholder="Escriba aquí">`)}
        ${renglon('material_id', 'Viaje de', `<button type="button" data-escoger="material_id">${valorMaterial()}</button>`)}
        ${renglon('hora', 'Hora', `<input type="time" data-c="hora" value="${esc(b.hora)}">`)}
        ${renglon('entrega_id', 'Se entrega en', `<button type="button" data-escoger="entrega_id">${esc(entrega())}</button>`)}
      </div>`,
  };
  const valorMaterial = () => { const m = cat.materiales.find(x => x.id === b.material_id); return m ? esc(m.nombre) : '<i class="ej">Escoja el material</i>'; };
  const entrega = () => (cat.entregas || []).find(e => e.id === b.entrega_id)?.nombre || cliente()?.nombre || '';
  const renglon = (k, rotulo, control, marca = '') => `<label class="rw" data-caja="${k}"><span>${rotulo}</span>${control}<i data-marca="${k}">${marca}</i></label>`;
  const avisoPlaca = () => placaDistinta() ? `<div class="aviso-banda">La placa del ticket (${esc(b.placa_ticket)}) no es la de ${esc(camion().nombre)} (${esc(camion().placa)}). Revise que la foto sea de este viaje. Si está bien, puede seguir.</div>` : '';
  const botonFoto = () => {
    const n = b.fotos.length || b.previas?.length || 0;
    return `<span class="fila sin-corte">${Array.from({ length: n }, (_, i) => `<button type="button" class="btn chico" data-ver="${i}">Ver foto${n > 1 ? ' ' + (i + 1) : ''}</button>`).join('')}
      ${b.modo === 'mano' && n < 2 ? `<label class="btn chico">${entradaFoto('galeria', false, true)}📷 ${n ? 'Otra' : 'Foto'}</label>` : ''}</span>`;
  };

  // Lo que falta en cada pantalla: [casilla, mensaje]
  function faltantes(actual) {
    const vacia = k => !String(b[k] ?? '').trim(), m = [];
    if (actual === 'boleta') {
      const t = aToneladas(b.toneladas);
      if (pideFolio() && vacia('folio')) m.push(['folio', 'Falta']);
      if (vacia('toneladas') ? pideFolio() : !t || t > 100) m.push(['toneladas', vacia('toneladas') ? 'Falta' : 'Revise el peso']);
      if (!b.material_id) m.push(['material_id', 'Escoja uno']);
    }
    if (actual === 'interna') {
      if (vacia('guia')) m.push(['guia', 'Falta']);
      if (!b.camion_id) m.push(['camion_id', 'Falta']);
      if (vacia('num_viaje')) m.push(['num_viaje', 'Falta']);
      if (!b.material_id) m.push(['material_id', 'Falta']);
      if (!leerHora(b.hora)) m.push(['hora', 'Falta']);
    }
    return m;
  }
  const textoSeguir = actual => actual === 'interna' ? (b.id ? 'Reenviar viaje' : 'Enviar viaje') : actual === 'fotos' && !b.leidas && sePuedeLeer() ? 'Leer fotos' : 'Siguiente';
  function marcarFaltantes(actual) {
    const sig = el.querySelector('#sig');
    if (!intento || !sig) return;
    const m = faltantes(actual);
    el.querySelectorAll('[data-caja]').forEach(c => {
      const x = m.find(y => y[0] === c.dataset.caja), i = c.querySelector('[data-marca]');
      c.classList.toggle('falta', !!x);
      if (x) i.innerHTML = `<em class="rojo">${x[1]}</em>`; else if (i.querySelector('.rojo')) i.innerHTML = '';
    });
    sig.textContent = m.length ? (m.length === 1 ? 'Falta 1 dato' : `Faltan ${m.length} datos`) : textoSeguir(actual);
  }

  function pintar() {
    const ps = pasos(), actual = ps[paso];
    b.paso = actual; guardar();
    // «De dónde sale» es parte del paso del cliente: no suma en la cuenta
    const cuenta = ps.filter(x => x !== 'sale'), va = cuenta.indexOf(actual === 'sale' ? 'cliente' : actual);
    if (actual === 'interna' && b.horaAuto) { b.hora = horaAhora(); guardar(); }
    el.innerHTML = `<div class="chofer-max ${actual === 'interna' ? 'junta' : ''}">
      ${b.id ? `<div class="aviso-banda">Corrigiendo viaje devuelto${b.nota ? ': ' + esc(b.nota) : ''}</div>` : ''}
      <div class="fila entre"><span class="suave">${b.id ? 'Corregir viaje' : 'Nuevo viaje'}${actual === 'sale' ? ' · ' + esc(cliente().nombre) : actual === 'interna' ? ' · ' + fechaCorta(b.fecha || hoy()) : ''}</span><span class="suave">Paso ${va + 1} de ${cuenta.length}</span></div>
      ${recuperado ? bandaBorrador(b.id ? 'corrección' : 'viaje') : ''}
      <div class="pasos">${cuenta.map((_, i) => `<i class="${i <= va ? 'hecho' : ''}"></i>`).join('')}</div>
      ${vistas[actual]()}
      ${actual === 'modo' && !b.id ? '' : `<div class="botones-paso">
        <button class="btn grande" id="atras">${paso === 0 ? 'Cancelar' : 'Atrás'}</button>
        ${actual === 'modo' ? '' : `<button class="btn primario grande" id="sig">${textoSeguir(actual)}</button>`}
      </div>`}
    </div>`;
    conectar(actual);
    marcarFaltantes(actual);
  }

  function conectar(actual) {
    const q = s => el.querySelector(s);
    if (q('#botar')) q('#botar').onclick = async () => {
      if (!await confirmar('¿Borrar lo que llevaba y empezar de cero?', { si: 'Empezar de cero', peligro: true })) return;
      borrador.borrar(caja); nuevoViaje(el, params);
    };
    ['#camara', '#galeria'].forEach(s => { const i = q(s); if (i) i.onchange = async e => {
      if (!e.target.files.length) return;
      const archivos = [...e.target.files];
      if (actual === 'modo') { b.modo = 'fotos'; b.fotos = []; originales.length = 0; }
      await agregar(archivos);
      if (actual === 'modo' || actual === 'fotos') ir('fotos'); else pintar();
    }; });
    if (q('#mano')) q('#mano').onclick = () => { if (b.modo !== 'mano') { b.fotos = []; originales.length = 0; } b.modo = 'mano'; guardar(); ir('cliente'); };
    if (q('#previas')) q('#previas').onclick = () => { b.modo = 'previas'; b.fotos = []; ir('cliente'); };
    if (actual === 'modo') ofrecerLector(q('#lector'));
    el.querySelectorAll('[data-quitar]').forEach(x => x.onclick = () => { b.fotos.splice(+x.dataset.quitar, 1); originales.splice(+x.dataset.quitar, 1); b.leidas = false; guardar(); pintar(); });
    el.querySelectorAll('[data-ver]').forEach(x => x.onclick = async () => {
      const i = +x.dataset.ver;
      try { verFoto(b.fotos.length ? b.fotos[i] : await traerFoto(api, b.previas[i])); } catch (e) { toast(e.message, 'error'); }
    });
    const verPeso = () => {
      const c = q('#peso'); if (!c) return;
      const t = aToneladas(b.toneladas);
      c.textContent = !String(b.toneladas).trim() ? 'Puede escribirlo en kilos o en toneladas.' : t && t <= 100 ? `= ${toneladas(t)} toneladas` : 'Revise el peso.';
    };
    el.querySelectorAll('[data-c]').forEach(c => c.oninput = () => {
      const k = c.dataset.c; b[k] = c.value;
      if (k === 'hora') b.horaAuto = false;
      guardar();
      if (!sinCambio(k)) q(`[data-marca=${k}]`).innerHTML = '';
      if (k === 'toneladas') verPeso();
      marcarFaltantes(actual);
    });
    verPeso();
    if (actual === 'cliente') {
      const conRuta = cat.clientes.filter(c => rutasDe(c.id).length).map(c => ({ id: c.id, txt: c.nombre }));
      const mas = usados.map(u => conRuta.find(c => c.id === u.cliente_id)).filter(Boolean).slice(0, 4);
      if (!conRuta.length) q('#escoger').innerHTML = '<div class="vacio">Todavía no hay clientes con ruta. Avísele al administrador.</div>';
      else listaBuscable(q('#escoger'), { valor: b.cliente_id, ph: 'Buscar cliente…', grupos: [{ titulo: 'Los que más usa', botones: true, items: mas }, { titulo: mas.length ? 'Todos' : '', items: conRuta }],
        alEscoger: id => {
          if (b.cliente_id !== +id) {
            b.cliente_id = +id;
            const rs = rutasDe(b.cliente_id), ultima = usados.find(u => u.cliente_id === b.cliente_id)?.ruta_id;
            b.ruta_id = rs.length === 1 ? rs[0].id : rs.find(x => x.id === ultima)?.id || null;
            b.entrega_id = (cat.entregas || []).some(e => e.id === cliente().entrega_id) ? cliente().entrega_id : null;
            // Un material escogido para otro cliente no se arrastra si este no lo lleva (el leído del ticket sí se deja)
            const suyos = cliente().materiales || [];
            if (suyos.length && !suyos.includes(b.material_id) && b.material_id !== b.materialLeido) b.material_id = null;
          }
          guardar(); mover(1);
        } });
    }
    if (actual === 'sale') {
      const rs = rutasDe(b.cliente_id).map(x => ({ id: x.id, txt: x.origen }));
      const ultima = rs.filter(x => x.id === usados.find(u => u.cliente_id === b.cliente_id)?.ruta_id);
      listaBuscable(q('#escoger'), { valor: b.ruta_id, ph: 'Buscar lugar…', alEscoger: id => { b.ruta_id = +id; guardar(); mover(1); },
        grupos: [{ titulo: 'La última vez', items: ultima }, { titulo: ultima.length ? 'Otros' : '', items: rs.filter(x => !ultima.includes(x)) }] });
    }
    el.querySelectorAll('[data-ir]').forEach(x => x.onclick = () => ir(x.dataset.ir));
    el.querySelectorAll('[data-escoger]').forEach(x => x.onclick = async () => {
      const k = x.dataset.escoger, item = m => ({ id: m.id, txt: m.nombre, sub: m.placa });
      const suyos = cat.materiales.filter(m => (cliente()?.materiales || []).includes(m.id));
      const listas = {
        camion_id: ['¿Cuál camión?', 'Buscar camión…', [{ items: cat.camiones.map(item) }]],
        material_id: ['¿Qué material?', 'Buscar material…', [{ titulo: `Los de ${cliente()?.nombre || ''}`, items: suyos.map(item) }, { titulo: suyos.length ? 'Otros' : '', items: cat.materiales.filter(m => !suyos.includes(m)).map(item) }]],
        entrega_id: ['¿Dónde se entrega?', 'Buscar lugar…', [{ items: [{ id: 0, txt: cliente()?.nombre || 'Donde el cliente', sub: 'Donde el cliente' }, ...(cat.entregas || []).map(item)] }]],
      }[k];
      const id = await escoger(listas[0], { ph: listas[1], grupos: listas[2], valor: b[k] ?? (k === 'entrega_id' ? 0 : null) });
      if (id === null) return;
      b[k] = +id || null; guardar(); pintar();
    });
    if (q('#atras')) q('#atras').onclick = () => { if (paso === 0) { location.hash = '#/misviajes'; return; } mover(-1); };
    if (q('#sig')) q('#sig').onclick = () => siguiente(actual);
  }

  // Descarga única del lector, para hacerla con wifi antes de salir
  async function ofrecerLector(caja) {
    if (!sePuedeLeer() || await yaDescargado() || !caja.isConnected) return;
    caja.innerHTML = `<div class="tarjeta" style="margin-top:16px"><b>Lector de fotos</b><p class="suave" style="margin:6px 0 10px">Se descarga una sola vez (${PESO_MB} MB). Mejor con wifi. Después lee sin señal.</p>
      <button class="btn ancho" id="bajar">Descargar ahora</button></div>`;
    caja.querySelector('#bajar').onclick = async e => {
      const t = e.target; t.disabled = true;
      try { await prepararLector((que, n) => { t.textContent = que === 'descarga' ? `Descargando… ${n} %` : 'Preparando…'; }); caja.innerHTML = '<p class="verde" style="text-align:center">✓ Lector listo</p>'; }
      catch (err) { toast(err.message, 'error'); t.disabled = false; t.textContent = 'Descargar ahora'; }
    };
  }

  async function leerFotos() {
    const mio = ++turno;
    el.innerHTML = `<div class="chofer-max leyendo"><div class="rueda"></div><div class="pregunta" id="que">Leyendo las fotos…</div>
      <div class="progreso"><i style="width:0"></i></div><p class="suave">Puede durar unos segundos. No cierre la app.</p>
      <button class="btn grande ancho" id="saltar">Mejor lleno a mano</button></div>`;
    el.querySelector('#saltar').onclick = () => { turno++; ir('cliente'); };
    const vigente = () => mio === turno && el.isConnected && !!el.querySelector('.leyendo');
    const n = b.fotos.length, todo = [];
    try {
      for (let i = 0; i < n; i++) {
        const c = originales[i] || await abrirFoto(b.fotos[i]);
        const r = await leerFoto(c, (que, pct) => {
          if (!vigente()) return;
          el.querySelector('#que').textContent = que === 'descarga' ? 'Descargando el lector (solo una vez)…' : que === 'abrir' ? 'Preparando el lector…' : `Leyendo foto ${i + 1} de ${n}…`;
          el.querySelector('.progreso i').style.width = (que === 'leer' ? (i * 100 + pct) / n : pct) + '%';
        });
        if (!vigente()) return;
        if (r.giro) { b.fotos[i] = fotoParaEnviar(c, r.giro); originales[i] = null; }
        todo.push(r.textos);
      }
    } catch (e) {
      if (!vigente()) return;
      toast(e.message + ' Llene los datos a mano.', 'error');
      ir('cliente'); return;
    }
    // Quita lo leído antes que nadie corrigió, y pone lo nuevo sin pisar lo escrito a mano
    Object.keys(b.leido).forEach(k => { if (sinCambio(k)) b[k] = ''; });
    b.leido = {}; b.revisar = []; b.placa_ticket = null; b.fecha_ticket = null;
    const poner = (k, v, dudoso) => { if (!v || String(b[k]).trim()) return; b[k] = v; b.leido[k] = v; if (dudoso) b.revisar.push(k); };
    for (const t of todo) {
      const x = entenderTicket(t, { placa: camion()?.placa, materiales: cat.materiales });
      poner('guia', numeroBoleta(t), true);
      if (!x.esTicket) continue;
      poner('folio', x.folio, x.revisar.includes('folio'));
      poner('toneladas', toneladas(x.toneladas), x.revisar.includes('toneladas'));
      b.placa_ticket ||= x.placa; b.fecha_ticket ||= x.fecha;
      if (x.material_id && (!b.material_id || b.material_id === b.materialLeido)) b.material_id = b.materialLeido = x.material_id;
    }
    b.leidas = true; guardar();
    if (!b.leido.folio && !b.leido.toneladas) toast('No se pudo leer el ticket. Llene los datos o tome otra foto más de cerca.', 'error');
    ir('cliente');
  }

  async function siguiente(actual) {
    if (actual === 'fotos') {
      if (!b.fotos.length) return toast('Primero ponga una foto', 'error');
      if (!b.leidas && sePuedeLeer()) return leerFotos();
    }
    if (actual === 'cliente' && !b.cliente_id) return toast('Escoja el cliente', 'error');
    if (actual === 'sale' && !b.ruta_id) return toast('Escoja de dónde sale', 'error');
    const faltan = faltantes(actual);
    if (faltan.length) { // no deja avanzar: marca en rojo y lleva a la primera casilla
      intento = true; marcarFaltantes(actual);
      const c = el.querySelector(`[data-caja=${faltan[0][0]}]`);
      c.scrollIntoView({ block: 'center' });
      c.querySelector('input')?.focus();
      return;
    }
    if (actual !== 'interna') return mover(1);
    const btn = el.querySelector('#sig'), con = conBoletaCliente();
    btn.disabled = true; btn.textContent = 'Enviando…';
    try {
      await api(b.id ? 'viaje_reenviar' : 'viaje_nuevo', {
        id: b.id, foto: b.fotos[0] || null, foto2: b.fotos[1] || null, sin_foto: !b.fotos.length && !b.previas?.length,
        camion_id: b.camion_id, ruta_id: b.ruta_id, material_id: b.material_id, entrega_id: b.entrega_id,
        guia: b.guia, folio: con ? b.folio : null, num_viaje: b.num_viaje, hora: leerHora(b.hora), toneladas: con ? aToneladas(b.toneladas) : null,
        placa_ticket: b.placa_ticket, fecha_ticket: b.fecha_ticket, leidos: Object.keys(b.leido).filter(sinCambio).join(','),
      });
      borrador.borrar(caja);
      el.innerHTML = `<div class="chofer-max" style="text-align:center;padding-top:40px">
        <div style="font-size:4rem">✅</div><div class="pregunta">¡Viaje enviado!</div>
        <p class="suave">Quedó “Por revisar”. El administrador lo va a revisar.</p>
        <div class="fila" style="justify-content:center;margin-top:20px">
          <a class="btn grande" href="#/misviajes">Mis viajes</a><button class="btn primario grande" id="otro">Otro viaje</button></div></div>`;
      el.querySelector('#otro').onclick = () => { location.hash = '#/viaje'; nuevoViaje(el, []); };
    } catch (e) {
      toast(e.message, 'error');
      btn.disabled = false; btn.textContent = b.id ? 'Reenviar viaje' : 'Enviar viaje';
    }
  }
  if (recuperado) paso = Math.max(0, pasos().indexOf(b.paso));
  pintar();
}

// ===== Diésel =====
export async function diesel(el) {
  const cat = await catalogos();
  const p = sesion.perfil;
  const fijo = p.camion_id && cat.camiones.find(c => c.id === p.camion_id);
  const fotos = { factura: null, odo: null };
  const datos = { camion_id: fijo?.id || (cat.camiones.length === 1 ? cat.camiones[0].id : ''), litros: '', precio_litro: '', monto: '', odometro: '', estacion: '' };
  const previo = borrador.leer('diesel');
  let recuperado = !!previo;
  if (previo) { Object.assign(fotos, previo.fotos); Object.assign(datos, previo.datos); }
  if (fijo) datos.camion_id = fijo.id;
  const guardar = () => { if (el.isConnected) borrador.guardar('diesel', { fotos, datos }); };
  const zona = (k, titulo) => `<div class="grupo">${titulo}</div>
    ${fotos[k] ? `<div class="foto-lista"><img src="${esc(fotos[k])}" alt="${titulo}" data-ver="${k}"></div>` : ''}
    <div class="dos-botones"><label class="btn grande">${entradaFoto('cam-' + k, true)}📷 ${fotos[k] ? 'Tomar otra' : 'Cámara'}</label>
      <label class="btn grande">${entradaFoto('gal-' + k, false)}🖼️ ${fotos[k] ? 'Subir otra' : 'Galería'}</label></div>`;
  const casilla = (k, rotulo, ej, modo = 'decimal', extra = '') => `<label class="campo medio"><span>${rotulo}</span><input type="text" inputmode="${modo}" autocomplete="off" data-c="${k}" value="${esc(datos[k])}" placeholder="Ej.: ${ej}" ${extra}></label>`;

  function pintar() {
    el.innerHTML = `<div class="chofer-max">
      <div class="pregunta">Carga de diésel</div>
      ${recuperado ? bandaBorrador('carga') : ''}
      ${zona('factura', 'Foto de la factura')}${zona('odo', 'Foto del odómetro')}
      <div class="campos juntos" style="margin-top:16px">
        ${fijo ? `<div class="campo"><span>Camión</span><div class="entrada" style="display:flex;align-items:center">${esc(fijo.nombre)}${fijo.placa ? ' · ' + esc(fijo.placa) : ''}</div></div>`
               : `<label class="campo"><span>Camión</span><select data-c="camion_id"><option value="">Escoja…</option>
                  ${cat.camiones.map(c => `<option value="${c.id}" ${String(c.id) === String(datos.camion_id) ? 'selected' : ''}>${esc(c.nombre)}</option>`).join('')}</select></label>`}
        ${casilla('litros', 'Litros', '180')}${casilla('precio_litro', 'Precio por litro ₡', '700')}
        ${casilla('monto', 'Monto pagado ₡', '126000', 'numeric')}${casilla('odometro', 'Kilometraje', '430450', 'numeric')}
        <label class="campo"><span>Estación de servicio</span><input type="text" data-c="estacion" list="estaciones" autocomplete="off" value="${esc(datos.estacion)}" placeholder="Nombre de la bomba"></label>
        <datalist id="estaciones">${(cat.estaciones || []).map(e => `<option value="${esc(e)}">`).join('')}</datalist>
      </div>
      <div class="aviso-banda oculto" id="aviso" style="margin-top:14px"></div>
      <button class="btn primario grande ancho" id="enviar" style="margin-top:18px">Enviar carga</button>
      <p class="suave chico" style="text-align:center">Quedará “Por revisar”.</p></div>`;
    const cuenta = () => avisoDiesel(leerNumero(datos.litros), leerNumero(datos.precio_litro), leerNumero(datos.monto));
    const revisar = () => { const a = cuenta(), c = el.querySelector('#aviso'); c.textContent = a + (a ? ' Revise.' : ''); c.classList.toggle('oculto', !a); };
    el.querySelectorAll('[data-c]').forEach(c => { c.oninput = c.onchange = () => { datos[c.dataset.c] = c.value; guardar(); revisar(); }; });
    revisar();
    const botar = el.querySelector('#botar');
    if (botar) botar.onclick = async () => {
      if (!await confirmar('¿Borrar lo que llevaba y empezar de cero?', { si: 'Empezar de cero', peligro: true })) return;
      borrador.borrar('diesel'); diesel(el);
    };
    el.querySelectorAll('[data-ver]').forEach(x => x.onclick = () => verFoto(fotos[x.dataset.ver]));
    for (const k of ['factura', 'odo']) for (const s of ['cam-', 'gal-']) el.querySelector('#' + s + k).onchange = async e => {
      if (!e.target.files[0]) return;
      try { fotos[k] = fotoParaEnviar(await abrirFoto(e.target.files[0])); guardar(); } catch (err) { toast(err.message, 'error'); }
      pintar();
    };
    el.querySelector('#enviar').onclick = async e => {
      const litros = leerNumero(datos.litros), monto = leerNumero(datos.monto), precio = leerNumero(datos.precio_litro), btn = e.target;
      if (!datos.camion_id) return toast('Escoja el camión', 'error');
      if (!litros || litros <= 0) return toast('Escriba los litros', 'error');
      if (!monto || monto <= 0) return toast('Escriba el monto pagado', 'error');
      if (cuenta() && !await confirmar(cuenta() + ' ¿Enviar así?', { si: 'Está bien así, enviar', no: 'Corregir' })) return;
      btn.disabled = true; btn.textContent = 'Enviando…';
      try {
        await api('diesel_nuevo', { camion_id: datos.camion_id, litros, monto, precio_litro: precio, estacion: datos.estacion,
          odometro: leerNumero(datos.odometro), foto: fotos.factura || fotos.odo, foto2: fotos.factura ? fotos.odo : null });
        borrador.borrar('diesel');
        el.innerHTML = `<div class="chofer-max" style="text-align:center;padding-top:40px"><div style="font-size:4rem">⛽</div>
          <div class="pregunta">¡Carga enviada!</div><p class="suave">Quedó “Por revisar”.</p>
          <a class="btn primario grande" href="#/viaje" style="margin-top:16px">Volver</a></div>`;
      } catch (err) { toast(err.message, 'error'); btn.disabled = false; btn.textContent = 'Enviar carga'; }
    };
  }
  pintar();
}

// ===== Mis viajes =====
export async function misViajes(el) {
  const r = await api('mis_viajes');
  let pest = 'viajes';
  function pintar() {
    const lista = pest === 'viajes' ? r.viajes : r.diesel;
    el.innerHTML = `<div class="chofer-max">
      <div class="encabezado"><h1>Mis viajes</h1>
        <div class="segmento"><button data-p="viajes" class="${pest === 'viajes' ? 'activo' : ''}">Viajes</button><button data-p="diesel" class="${pest === 'diesel' ? 'activo' : ''}">Diésel</button></div></div>
      <p class="suave chico">Últimos 60 días</p>
      ${!lista.length ? '<div class="vacio">Todavía no hay nada aquí.</div>' : lista.map(v => pest === 'viajes' ? `
        <div class="item"><div>
          <div class="t">${esc(v.cliente || '')} · ${esc(v.material || '')}</div>
          <div class="s">${fechaCorta(v.fecha)} · ${esc(v.camion)} · ${num(v.km)} km${v.guia ? ' · boleta ' + esc(v.guia) : ''}${v.num_viaje ? ' · viaje ' + esc(v.num_viaje) : ''}</div>
          ${v.estado === 'devuelto' && v.nota ? `<div class="rojo chico" style="margin-top:4px">Motivo: ${esc(v.nota)}</div>` : ''}
        </div><div style="text-align:right">${badge(v.estado)}
          ${v.estado === 'devuelto' ? `<div style="margin-top:8px"><a class="btn chico primario" href="#/viaje/${v.id}">Corregir</a></div>` : ''}
          ${v.foto_id ? `<div style="margin-top:6px"><button class="btn chico" data-foto="${v.foto_id}">Foto</button></div>` : ''}</div></div>` : `
        <div class="item"><div><div class="t">${num(v.litros, 2)} litros</div>
          <div class="s">${fechaCorta(v.fecha)} · ${esc(v.camion)}${v.odometro ? ' · ' + num(v.odometro) + ' km' : ''}</div>
          ${v.estado === 'devuelto' && v.nota ? `<div class="rojo chico">Motivo: ${esc(v.nota)}</div>` : ''}</div>${badge(v.estado)}</div>`).join('')}
    </div>`;
    el.querySelectorAll('[data-p]').forEach(b => b.onclick = () => { pest = b.dataset.p; pintar(); });
    el.querySelectorAll('[data-foto]').forEach(b => b.onclick = async () => {
      try { verFoto(await traerFoto(api, +b.dataset.foto)); } catch (e) { toast(e.message, 'error'); }
    });
  }
  pintar();
}

// ===== Mi camión =====
export async function miCamion(el) {
  const r = await api('mi_camion');
  const c = r.camion;
  if (!c) {
    el.innerHTML = `<div class="chofer-max"><h1>Mi camión</h1><div class="vacio">No tiene un camión asignado. Avísele al administrador.</div></div>`;
    return;
  }
  el.innerHTML = `<div class="chofer-max">
    <span class="suave">Mi camión</span><h1>${esc(c.nombre)}</h1>
    <p class="suave">${esc([c.placa, c.marca, c.anio].filter(Boolean).join(' · '))}</p>
    <div class="rejilla dos">
      <div class="tarjeta"><div class="etiqueta">Odómetro</div><div class="cifra">${num(c.odometro)} km</div></div>
      <div class="tarjeta"><div class="etiqueta">Este mes</div><div class="cifra">${num(c.viajes_mes)} viajes</div><div class="suave chico">${num(c.km_mes)} km</div></div>
    </div>
    <div class="tarjeta" style="margin-top:12px">${bloqueAceite(c)}</div>
  </div>`;
}

export function bloqueAceite(c) {
  const ua = c.ultimo_aceite;
  if (!ua || ua.odometro == null) {
    return `<b>Cambio de aceite</b><p class="suave chico">Todavía no hay un cambio de aceite registrado con kilometraje.</p>
      ${c.ultimas_llantas ? `<p class="suave chico">Llantas: ${fechaCorta(c.ultimas_llantas.fecha)}</p>` : ''}`;
  }
  const toca = ua.odometro + c.aceite_cada_km;
  const faltan = toca - c.odometro;
  const pct = Math.max(0, Math.min(100, ((c.odometro - ua.odometro) / c.aceite_cada_km) * 100));
  return `<div class="fila entre"><b>Cambio de aceite</b><span class="${faltan <= 0 ? 'rojo' : faltan < 1000 ? 'amarillo' : 'naranja'}">${faltan <= 0 ? `pasado por ${num(-faltan)} km` : `faltan ${num(faltan)} km`}</span></div>
    <div class="progreso ${faltan <= 0 ? 'malo' : ''}"><i style="width:${pct}%"></i></div>
    <div class="suave chico">Último: ${fechaCorta(ua.fecha)} a ${num(ua.odometro)} km · toca a los ${num(toca)} km${c.ultimas_llantas ? ` · Llantas: ${fechaCorta(c.ultimas_llantas.fecha)}${c.ultimas_llantas.descripcion ? ' (' + esc(c.ultimas_llantas.descripcion) + ')' : ''}` : ''}</div>`;
}
