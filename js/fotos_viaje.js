// Fotos de la boleta en el formulario de viaje del administrador: tomar, subir, quitar y leer los datos.
import { api } from './api.js';
import { esc, toast, abrirFoto, fotoParaEnviar, traerFoto, verFoto, toneladas, fechaCorta, soloNumeros } from './util.js';
import { leerFoto, sePuedeLeer, yaDescargado, PESO_MB } from './lector.js';
import { entenderTicket, numeroBoleta } from './boleta.js';

const MAXIMO = 2;
const LEIBLES = ['guia', 'folio', 'toneladas', 'material_id'];
const telefono = () => matchMedia('(pointer: coarse)').matches;

// Pone la parte de fotos en «caja». Devuelve { enviar(): lo que se manda al guardar, o undefined si no cambió, ocupado(): si todavía está abriendo una foto }
export function fotosViaje(caja, form, v, d) {
  // Cada foto: { id } si ya estaba guardada, { src } si es nueva; «grande» es la original, solo para leer
  const fotos = [v.foto_id, v.foto2_id].filter(Boolean).map(id => ({ id }));
  const leido = {}; // lo que puso el lector: si el administrador lo cambia, deja de ser «leído»
  let cambio = false, abriendo = false, leyendo = '', nota = null;
  const vigente = () => caja.isConnected;

  function pintar() {
    if (!vigente()) return;
    const cabe = fotos.length < MAXIMO, quieto = abriendo || leyendo ? 'disabled' : '';
    const entrada = (txt, camara) => `<label class="btn ${quieto && 'apagado'}"><input type="file" accept="image/*" ${camara ? 'capture="environment"' : 'multiple'} ${quieto} hidden>${txt}</label>`;
    caja.innerHTML = `<div class="grupo">Fotos de la boleta <span class="suave chico">(hasta ${MAXIMO}, si las tiene)</span></div>
      <div class="fotos-viaje">${fotos.map((f, i) => `<div class="mini"><button type="button" class="mini-foto" data-ver="${i}" aria-label="Ver foto ${i + 1}">${f.src ? `<img src="${esc(f.src)}" alt="Foto ${i + 1}">` : '📷'}</button>
        <button type="button" class="mini-quitar" data-quitar="${i}" ${quieto} aria-label="Quitar foto ${i + 1}">×</button></div>`).join('')}
        ${cabe ? `${telefono() ? entrada('📷 Tomar', true) : ''}${entrada(telefono() ? '🖼️ Subir' : '🖼️ Subir foto', false)}` : ''}</div>
      ${fotos.length && sePuedeLeer() ? `<button type="button" class="btn primario ancho" data-leer ${quieto}>${esc(leyendo || 'Leer la foto y llenar los datos')}</button>` : ''}
      ${nota ? `<div class="aviso-banda ${nota.bien ? 'bien' : ''}">${nota.lineas.map(esc).join('<br>')}</div>` : ''}`;
    caja.querySelectorAll('input[type=file]').forEach(i => { i.onchange = () => agregar([...i.files]); });
    caja.querySelectorAll('[data-quitar]').forEach(b => { b.onclick = () => { fotos.splice(+b.dataset.quitar, 1); cambio = true; nota = null; pintar(); }; });
    caja.querySelectorAll('[data-ver]').forEach(b => { b.onclick = async () => {
      const f = fotos[+b.dataset.ver];
      try { verFoto(f.src || await traerFoto(api, f.id)); } catch (e) { toast(e.message, 'error'); }
    }; });
    const leer = caja.querySelector('[data-leer]');
    if (leer) leer.onclick = leerTodo;
    // Descarga única del lector: que sepa antes de tocar
    if (leer && !leyendo) yaDescargado().then(si => { if (!si && leer.isConnected) leer.insertAdjacentHTML('afterend', `<p class="suave chico aviso-lector">La primera vez descarga el lector (${PESO_MB} MB).</p>`); });
  }

  async function agregar(archivos) {
    if (!archivos.length) return;
    const lista = archivos.slice(0, MAXIMO - fotos.length);
    if (archivos.length > lista.length) toast(`Son máximo ${MAXIMO} fotos por viaje`, 'error');
    abriendo = true; nota = null; pintar();
    for (const a of lista) {
      try { const grande = await abrirFoto(a); fotos.push({ src: fotoParaEnviar(grande), grande }); cambio = true; }
      catch (e) { toast(e.message, 'error'); }
    }
    abriendo = false; pintar();
  }

  const campo = k => form.elements[k];
  const sinCambio = k => leido[k] !== undefined && campo(k).value === leido[k];
  function marcar(k, txt = '', clase = 'verde') {
    const s = campo(k).closest('.campo').querySelector('span');
    s.querySelector('em')?.remove();
    if (txt) s.insertAdjacentHTML('beforeend', ` <em class="${clase}">${txt}</em>`);
  }

  async function leerTodo() {
    leyendo = 'Leyendo…'; nota = null; pintar();
    const decir = t => { leyendo = t; const b = caja.querySelector('[data-leer]'); if (b) b.textContent = t; };
    const todo = [];
    try {
      for (const [i, f] of fotos.entries()) {
        const grande = f.grande || await abrirFoto(f.src || await traerFoto(api, f.id));
        const r = await leerFoto(grande, (que, n) => decir(que === 'descarga' ? `Descargando el lector… ${n} %` : que === 'abrir' ? 'Preparando el lector…' : `Leyendo foto ${i + 1} de ${fotos.length}…`));
        if (!vigente()) return;
        if (r.giro && !f.id) f.src = fotoParaEnviar(grande, r.giro); // la nueva se guarda derecha
        todo.push(r.textos);
      }
    } catch (e) {
      leyendo = ''; nota = { lineas: [`${e.message} Llene los datos a mano.`] }; pintar(); return;
    }
    llenar(todo);
    leyendo = ''; pintar();
  }

  // Pone lo leído solo donde está vacío: nunca pisa lo que ya escribió el administrador
  function llenar(todo) {
    LEIBLES.forEach(k => { if (sinCambio(k)) campo(k).value = ''; marcar(k); delete leido[k]; });
    const placa = soloNumeros(d.camiones.find(c => String(c.id) === campo('camion_id').value)?.placa);
    let puestos = 0, vistos = 0, placaTicket = '', fechaTicket = '';
    const poner = (k, valor, dudoso) => {
      if (!valor || leido[k] !== undefined) return;
      vistos++;
      if (campo(k).value.trim()) return;
      campo(k).value = valor;
      if (campo(k).value !== String(valor)) { campo(k).value = ''; return; } // material que no está en la lista
      leido[k] = campo(k).value; puestos++;
      marcar(k, dudoso ? 'revise' : '✓ leído', dudoso ? 'amarillo' : 'verde');
    };
    for (const t of todo) {
      const x = entenderTicket(t, { placa, materiales: d.materiales.filter(m => m.activo) });
      poner('guia', numeroBoleta(t), true); // va escrito a mano: siempre se pide revisarlo
      if (!x.esTicket) continue;
      poner('folio', x.folio, x.revisar.includes('folio'));
      poner('toneladas', toneladas(x.toneladas), x.revisar.includes('toneladas'));
      poner('material_id', x.material_id);
      placaTicket ||= x.placa || ''; fechaTicket ||= x.fecha || '';
    }
    const lineas = [], dudas = [];
    if (placaTicket && placa && placaTicket !== placa) dudas.push(`La placa del ticket es ${placaTicket} y la del camión es ${placa}.`);
    if (fechaTicket && fechaTicket !== campo('fecha').value) dudas.push(`El ticket dice ${fechaCorta(fechaTicket)}. Revise la fecha del viaje.`);
    if (puestos) lineas.push(`✓ ${puestos === 1 ? 'Se llenó 1 dato. Revíselo' : `Se llenaron ${puestos} datos. Revíselos`} antes de guardar.`);
    else lineas.push(vistos ? 'Los datos leídos ya estaban llenos. No se cambió nada.' : 'No se pudo leer la foto. Llene los datos a mano o ponga otra más de cerca.');
    nota = { bien: puestos > 0 && !dudas.length, lineas: [...lineas, ...dudas] };
  }

  LEIBLES.forEach(k => campo(k).addEventListener('input', () => { if (!sinCambio(k)) marcar(k); }));
  pintar();
  fotos.forEach(f => traerFoto(api, f.id).then(src => { f.src = src; pintar(); }).catch(() => {}));
  return { enviar: () => cambio ? fotos.map(f => f.id || f.src) : undefined, ocupado: () => abriendo };
}
