// Revisar viajes y cargas de diésel con la foto al lado (administrador)
import { api } from './api.js';
import { esc, colones, num, fechaHora, toast, traerFoto, verFoto, leerNumero, opciones, toneladas, horaBonita, avisoDiesel, soloNumeros, fechaCorta } from './util.js';
import { aToneladas, leerHora } from './boleta.js';
import { datosAdmin } from './datos.js';
import { ponerPendientes } from './main.js';

export async function render(el) {
  const [d, r] = await Promise.all([datosAdmin(true), api('revisar_lista')]);
  const lista = [...r.viajes.map(v => ({ tipo: 'viaje', ...v })), ...r.diesel.map(x => ({ tipo: 'diesel', ...x }))];
  let i = 0;
  ponerPendientes(lista.length);

  const choferes = d.usuarios.filter(u => u.rol === 'chofer' || u.rol === 'admin');
  const sel = (k, lista2, val, vacio = '—') => `<select data-k="${k}"><option value="">${vacio}</option>${lista2.map(([v, t]) => `<option value="${v}" ${String(v) === String(val ?? '') ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
  const campo = (lbl, ctrl, medio = true) => `<label class="campo ${medio ? 'medio' : ''}"><span>${lbl}</span>${ctrl}</label>`;
  const inp = (k, v, modo = 'decimal') => `<input type="text" inputmode="${modo}" data-k="${k}" value="${esc(v ?? '')}">`;

  // Lo que el administrador debe mirar con cuidado
  function avisosViaje(x) {
    const a = [], placa = soloNumeros(d.camiones.find(c => String(c.id) === String(x.camion_id))?.placa);
    if (!x.foto_id) a.push('Sin foto: el chofer lo llenó a mano.');
    if (x.placa_ticket && placa && x.placa_ticket !== placa) a.push(`La placa del ticket es ${x.placa_ticket} y la del camión es ${placa}.`);
    if (x.fecha_ticket && x.fecha_ticket !== x.fecha) a.push(`El ticket dice ${fechaCorta(x.fecha_ticket)} y el viaje quedó con fecha ${fechaCorta(x.fecha)}.`);
    const daFolio = d.clientes.find(c => String(c.id) === String(x.cliente_id))?.da_folio;
    const faltan = [...(daFolio ? [['folio', 'folio'], ['toneladas', 'peso']] : []), ['guia', 'No. de boleta'], ['num_viaje', 'No. de viaje'], ['hora', 'hora']].filter(([k]) => x[k] === null || x[k] === undefined || x[k] === '').map(y => y[1]);
    if (faltan.length) a.push('Falta: ' + faltan.join(', ') + '.');
    return a;
  }
  const ponerAvisos = lista2 => { const c = el.querySelector('#avisos'); if (c) c.innerHTML = lista2.map(t => `<div class="aviso-banda" style="margin:10px 0 0">${esc(t)}</div>`).join(''); };

  function pintar() {
    if (!el.isConnected) return;
    ponerPendientes(lista.length);
    if (!lista.length) {
      el.innerHTML = `<h1>Revisar</h1><div class="tarjeta"><div class="vacio" style="font-size:1.1rem">✅ Todo revisado. No hay viajes ni cargas pendientes.</div></div>`;
      return;
    }
    if (i >= lista.length) i = lista.length - 1;
    const x = lista[i];
    const esViaje = x.tipo === 'viaje';
    const cabeza = `<div class="fila entre" style="margin-bottom:12px">
      <div class="suave">${esViaje ? 'Viaje' : 'Diésel'} ${i + 1} de ${lista.length}<span class="solo-pc"> · use las flechas ← → para pasar</span></div>
      <div class="fila"><button class="btn chico" data-mover="-1" ${i === 0 ? 'disabled' : ''}>←</button><button class="btn chico" data-mover="1" ${i === lista.length - 1 ? 'disabled' : ''}>→</button></div></div>`;
    let datos;
    if (esViaje) {
      const costoKm = Number(x.km) ? Number(x.costo_estimado) / Number(x.km) : 0;
      x._costoKm = x._costoKm ?? costoKm;
      x._leidos = x._leidos ?? (x.leidos || '').split(',');
      if (!x._listo) { x.toneladas = toneladas(x.toneladas); x.hora = horaBonita(x.hora); x._listo = true; }
      const de = k => x._leidos.includes(k) ? ' <em class="verde">✓ leído</em>' : x[k] ? ' <em>a mano</em>' : '';
      datos = `<div class="fila entre"><span class="suave">Enviado por ${esc(x.chofer || '—')} · ${esc(fechaHora(x.creado))}</span><span class="badge b-por_revisar">Por revisar</span></div>
        <div class="dato-grande" style="margin-top:6px">${esc(x.camion)}</div>
        <div style="font-size:1.15rem;font-weight:700">${esc(x.origen || '')} → ${esc(x.cliente || '')}</div>
        <div class="suave">${esc(x.material || '')} · ${num(x.km)} km automáticos</div>
        <div id="avisos"></div>
        <div class="campos" style="margin-top:14px">
          ${campo('Folio' + de('folio'), inp('folio', x.folio, 'text'))}
          ${campo('Peso neto (t)' + de('toneladas'), inp('toneladas', x.toneladas))}
          ${campo('No. de boleta (rojo)' + de('guia'), inp('guia', x.guia, 'text'))}
          ${campo('No. de viaje' + de('num_viaje'), inp('num_viaje', x.num_viaje, 'text'))}
          ${campo('Hora en que botó' + de('hora'), inp('hora', x.hora, 'text'))}
          ${campo('Tarifa del viaje ₡', inp('tarifa', x.tarifa, 'numeric'))}
        </div>
        <div class="trio" id="calc"></div>
        <details style="margin:6px 0 4px"><summary class="suave" style="cursor:pointer">¿Algo mal? Toque aquí para corregir camión, cliente, material, fecha…</summary>
          <div class="campos" style="margin-top:10px">
            ${campo('Fecha', `<input type="date" data-k="fecha" value="${esc(x.fecha)}">`)}
            ${campo('Camión', sel('camion_id', opciones(d.camiones), x.camion_id))}
            ${campo('Chofer', sel('chofer_id', opciones(choferes), x.chofer_id))}
            ${campo('Cliente y ruta', sel('ruta_id', d.rutas.map(r2 => [r2.id, `${r2.origen} → ${r2.cliente} · ${num(r2.km)} km`]), x.ruta_id))}
            ${campo('Material', sel('material_id', opciones(d.materiales), x.material_id))}
            ${campo('Se entrega en', sel('entrega_id', opciones((d.entregas || []).filter(e => e.activo || e.id === x.entrega_id)), x.entrega_id, 'Donde el cliente'))}
            ${campo('Km', inp('km', x.km))}
          </div></details>
        ${campo('Nota para el chofer (si se devuelve)', `<textarea data-k="nota" rows="2" placeholder="Ej.: la foto salió borrosa">${esc(x.nota || '')}</textarea>`, false)}`;
    } else {
      datos = `<div class="fila entre"><span class="suave">Enviado por ${esc(x.chofer || '—')} · ${esc(fechaHora(x.creado))}</span><span class="badge b-por_revisar">Por revisar</span></div>
        <div class="dato-grande" style="margin-top:6px">⛽ ${esc(x.camion)}</div>
        <div class="suave">Odómetro registrado del camión: ${num(x.odometro_camion)} km</div>
        <div id="avisos"></div>
        <div class="campos" style="margin-top:14px">
          ${campo('Litros', inp('litros', x.litros))}
          ${campo('Precio por litro ₡', inp('precio_litro', x.precio_litro))}
          ${campo('Monto ₡', inp('monto', x.monto, 'numeric'))}
          ${campo('Odómetro (km) — digítelo viendo la foto', inp('odometro', x.odometro, 'numeric'))}
          ${campo('Estación de servicio', inp('estacion', x.estacion, 'text'))}
          ${campo('Fecha', `<input type="date" data-k="fecha" value="${esc(x.fecha)}">`)}
          ${campo('Camión', sel('camion_id', opciones(d.camiones), x.camion_id))}
        </div>
        ${campo('Nota para el chofer (si se devuelve)', `<textarea data-k="nota" rows="2">${esc(x.nota || '')}</textarea>`, false)}`;
    }
    el.innerHTML = `${cabeza}<div class="revision">
      <div class="foto" id="foto">${x.foto_id ? '<div class="rueda"></div>' : '<span class="suave">Sin foto</span>'}</div>
      <div class="tarjeta">${datos}
        <div class="acciones"><button class="btn peligro grande" id="devolver">Devolver<span class="solo-pc">&nbsp;(D)</span></button>
        <button class="btn verde grande" id="aprobar" style="flex:1">Aprobar<span class="solo-pc">&nbsp;(A)</span></button></div>
      </div></div>`;

    if (x.foto_id) Promise.all([x.foto_id, x.foto2_id].filter(Boolean).map(id => traerFoto(api, id))).then(src => {
      const f = el.querySelector('#foto');
      if (!f || lista[i] !== x) return;
      f.classList.toggle('dos', src.length > 1);
      f.innerHTML = src.map((s, n) => `<img src="${esc(s)}" alt="Foto ${n + 1}">`).join('');
      f.querySelectorAll('img').forEach((m, n) => { m.onclick = () => verFoto(src[n]); });
    }).catch(() => { const f = el.querySelector('#foto'); if (f) f.innerHTML = '<span class="suave">No se pudo cargar la foto</span>'; });

    el.querySelectorAll('[data-mover]').forEach(b => b.onclick = () => mover(+b.dataset.mover));
    el.querySelectorAll('[data-k]').forEach(c => c.addEventListener('input', () => leer(x)));
    el.querySelectorAll('select[data-k]').forEach(c => c.addEventListener('change', () => {
      leer(x);
      if (c.dataset.k === 'ruta_id') {
        const rr = d.rutas.find(r2 => String(r2.id) === c.value);
        if (rr) { x.km = rr.km; x.tarifa = rr.tarifa; x.cliente_id = rr.cliente_id; pintar(); }
      }
    }));
    calcular(x);
    el.querySelector('#aprobar').onclick = () => decidir(x, true);
    el.querySelector('#devolver').onclick = () => decidir(x, false);
  }

  function leer(x) {
    el.querySelectorAll('[data-k]').forEach(c => { x[c.dataset.k] = c.value; });
    calcular(x);
  }
  function calcular(x) {
    if (x.tipo !== 'viaje') { const a = avisoDiesel(leerNumero(x.litros), leerNumero(x.precio_litro), leerNumero(x.monto)); ponerAvisos(a ? [a] : []); return; }
    ponerAvisos(avisosViaje(x));
    const c = el.querySelector('#calc'); if (!c) return;
    const km = leerNumero(x.km) || 0, tarifa = leerNumero(x.tarifa) || 0;
    const costo = Math.round(km * x._costoKm), gan = tarifa - costo;
    c.innerHTML = `<div><div class="etiqueta">Costo estimado</div><b>${colones(costo)}</b></div>
      <div><div class="etiqueta">Ganancia</div><b class="${gan < 0 ? 'rojo' : 'verde'}">${colones(gan)}</b></div>
      <div><div class="etiqueta">Por km</div><b>${km ? colones(gan / km) : '—'}</b></div>`;
  }

  async function decidir(x, aprobar) {
    leer(x);
    if (!aprobar && !String(x.nota || '').trim()) {
      toast('Escriba en la nota por qué se devuelve', 'error');
      el.querySelector('[data-k=nota]').focus();
      return;
    }
    const hora = x.tipo === 'viaje' ? leerHora(x.hora) : null;
    if (x.tipo === 'viaje' && String(x.hora || '').trim() && !hora) return toast('Escriba la hora así: 9:20 a. m.', 'error');
    const botones = el.querySelectorAll('#aprobar,#devolver');
    botones.forEach(b => b.disabled = true);
    try {
      if (x.tipo === 'viaje') {
        await api('viaje_guardar', {
          id: x.id, fecha: x.fecha, camion_id: x.camion_id, chofer_id: x.chofer_id, ruta_id: x.ruta_id, cliente_id: x.cliente_id,
          material_id: x.material_id, guia: x.guia, km: leerNumero(x.km), toneladas: aToneladas(x.toneladas), folio: x.folio, num_viaje: x.num_viaje, hora, entrega_id: x.entrega_id || null, tarifa: leerNumero(x.tarifa),
          nota: aprobar ? null : x.nota, estado: aprobar ? 'aprobado' : 'devuelto',
        });
      } else {
        await api('diesel_guardar', {
          id: x.id, fecha: x.fecha, camion_id: x.camion_id, litros: leerNumero(x.litros), monto: leerNumero(x.monto),
          precio_litro: leerNumero(x.precio_litro), estacion: x.estacion, odometro: leerNumero(x.odometro), nota: aprobar ? null : x.nota, estado: aprobar ? 'aprobado' : 'devuelto',
        });
      }
      toast(aprobar ? 'Aprobado ✓' : 'Devuelto al chofer');
      lista.splice(i, 1);
      pintar();
    } catch (e) { toast(e.message, 'error'); botones.forEach(b => b.disabled = false); }
  }

  function mover(n) { const j = i + n; if (j >= 0 && j < lista.length) { i = j; pintar(); } }

  const teclas = e => {
    if (!el.isConnected) { document.removeEventListener('keydown', teclas); return; }
    if (document.querySelector('.modal-fondo')) return;
    const escribiendo = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
    if (e.key === 'ArrowRight' && !escribiendo) mover(1);
    else if (e.key === 'ArrowLeft' && !escribiendo) mover(-1);
    else if (!escribiendo && (e.key === 'a' || e.key === 'A') && lista[i]) decidir(lista[i], true);
    else if (!escribiendo && (e.key === 'd' || e.key === 'D') && lista[i]) decidir(lista[i], false);
  };
  document.addEventListener('keydown', teclas);
  pintar();
}
