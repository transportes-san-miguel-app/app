// Tablero de rentabilidad (administrador)
import { api } from './api.js';
import { esc, colones, num, millones, mesNombre, mesCorto, fechaCorta, cargando, error, toast, db, hoy, inicioMes, finMes, ESTADOS } from './util.js';
import { datosAdmin } from './datos.js';
import { barraFiltros, filtroInicial, limpio } from './filtros.js';
import { descargarExcel } from './xlsx.js';

export function barrasMeses(por_mes, { bajo = false } = {}) {
  const max = Math.max(1, ...por_mes.map(m => Math.abs(m.ganancia)));
  return `<div class="barras ${bajo ? 'bajo' : ''}">${por_mes.map((m, i) => {
    const mes = +m.mes.slice(5, 7) - 1;
    const h = Math.round(Math.abs(m.ganancia) / max * 100);
    return `<div class="barra ${i === por_mes.length - 1 ? 'actual' : ''} ${m.ganancia < 0 ? 'neg' : ''}" title="${mesNombre(mes)}: ${colones(m.ganancia)}">
      <span class="v">${m.ganancia < 0 ? '−' : ''}${millones(Math.abs(m.ganancia))}</span><div class="b" style="height:${h}%"></div><span class="m">${mesCorto(mes)}</span></div>`;
  }).join('')}</div>`;
}

function titulo(f) {
  const d = f.desde, h = f.hasta;
  if (d && h && d.slice(0, 7) === h.slice(0, 7) && d.endsWith('-01') && (h === finMes(h) || h === hoy()))
    return `Ganancia de ${mesNombre(+d.slice(5, 7) - 1)} ${d.slice(0, 4)}`;
  if (d && d.endsWith('-01-01') && h && d.slice(0, 4) === h.slice(0, 4)) return `Ganancia acumulada ${d.slice(0, 4)}`;
  return `Ganancia del ${fechaCorta(d)} al ${fechaCorta(h)}`;
}

export async function render(el) {
  const d = await datosAdmin();
  const f = filtroInicial('filtro_tablero');
  let modo = db.get('tablero_modo') || 'mes';
  el.innerHTML = `<div class="encabezado no-imprimir"><button class="chip solo-cel" id="ver-filtros">📅 Fechas y filtros</button><div class="solo-pc"></div>
      <div class="fila"><button class="btn verde chico" id="excel">Excel</button><button class="btn blanco chico" id="pdf">PDF</button></div></div>
    <div id="filtros" class="no-imprimir cel-oculto"></div><div id="cuerpo"></div>`;
  el.querySelector('#ver-filtros').onclick = () => el.querySelector('#filtros').classList.toggle('cel-oculto');
  const cuerpo = el.querySelector('#cuerpo');
  let t = null;

  async function cargar() {
    barraFiltros(el.querySelector('#filtros'), f, d, cargar, { clave: 'filtro_tablero' });
    cargando(cuerpo);
    try { t = await api('tablero', limpio(f)); pintar(); } catch (e) { error(cuerpo, e); }
  }

  function pintar() {
    const gan = t.ingresos - t.costos;
    const ganPrev = t.previo.ingresos - t.previo.costos;
    const ganAnio = t.anio.ingresos - t.anio.costos;
    const cambio = ganPrev ? Math.round((gan - ganPrev) / Math.abs(ganPrev) * 100) : null;
    const porKm = t.km ? Math.round(gan / t.km) : null;
    const grande = modo === 'acumulado' ? ganAnio : gan;
    cuerpo.innerHTML = `
      <div class="solo-imprimir"><h2>Transportes San Miguel · Reporte de rentabilidad</h2><p>${fechaCorta(t.desde)} al ${fechaCorta(t.hasta)}</p></div>
      <div class="fila entre" style="align-items:flex-end">
        <div>
          <div class="suave chico">${modo === 'acumulado' ? `Ganancia acumulada ${t.hasta.slice(0, 4)}` : esc(titulo(f))} · en vivo</div>
          <div class="cifra-gigante ${grande < 0 ? 'rojo' : 'verde'}">${colones(grande)}</div>
          <div class="suave">${modo === 'acumulado'
            ? `Ingresos ${colones(t.anio.ingresos)} · Costos ${colones(t.anio.costos)} · del 01/01 al ${fechaCorta(t.hasta)}`
            : `Ingresos ${colones(t.ingresos)} · Costos ${colones(t.costos)} · ${num(t.km)} km · ${porKm !== null ? colones(porKm) + ' por km' : '— por km'}${cambio !== null ? ` · <span class="${cambio >= 0 ? 'verde' : 'rojo'}">${cambio >= 0 ? '+' : ''}${cambio}% vs mes anterior</span>` : ''}`}</div>
          ${t.costos_estimados ? '<div class="amarillo chico" style="margin-top:4px">Con estos filtros los costos son estimados (km × costo por km de cada camión).</div>' : ''}
        </div>
        <div class="segmento no-imprimir">${[['mes', 'Mes'], ['acumulado', 'Acumulado'], ['comparar', 'Comparar meses']].map(([k, v]) => `<button data-modo="${k}" class="${modo === k ? 'activo' : ''}">${v}</button>`).join('')}</div>
      </div>
      ${modo === 'comparar' ? comparar(t) : ranking(t)}
      <div class="columnas" style="margin-top:14px">
        <div class="tarjeta"><div class="fila entre"><b>Ganancia por mes</b><span class="suave chico">millones ₡</span></div>${barrasMeses(t.por_mes)}</div>
        <div>
          <div class="tarjeta"><b>Por ruta</b>${t.por_ruta.length ? `<ul class="lista-simple" style="margin-top:6px">${t.por_ruta.map(r => `<li><span>${esc(r.nombre)} · ${num(r.km)} km <span class="suave chico">(${r.viajes})</span></span><span>${colones(r.ingresos)}</span></li>`).join('')}</ul>` : '<p class="suave">Sin viajes en este período.</p>'}</div>
          <div class="tarjeta"><b>Por cobrar · ${colones(t.por_cobrar.reduce((s, c) => s + Number(c.monto), 0))}</b>${t.por_cobrar.length ? `<ul class="lista-simple" style="margin-top:6px">${t.por_cobrar.map(c => `<li><span>${esc(c.nombre)} · ${c.dias} días</span><span class="${c.dias > 15 ? 'amarillo' : ''}">${colones(c.monto)}</span></li>`).join('')}</ul>` : '<p class="suave">Nada pendiente de cobro.</p>'}</div>
        </div>
      </div>
      ${t.gastos_generales ? `<p class="suave chico" style="margin-top:10px">Los costos incluyen ${colones(t.gastos_generales)} de gastos generales (sin camión).</p>` : ''}`;
    cuerpo.querySelectorAll('[data-modo]').forEach(b => b.onclick = () => { modo = b.dataset.modo; db.set('tablero_modo', modo); pintar(); });
    cuerpo.querySelectorAll('[data-cam]').forEach(c => c.onclick = () => { location.hash = '#/camion/' + c.dataset.cam; });
  }

  el.querySelector('#pdf').onclick = () => window.print();
  el.querySelector('#excel').onclick = async e => {
    e.target.disabled = true;
    try {
      const fl = limpio(f);
      if (fl.pago) { fl.estado = fl.pago; delete fl.pago; }
      const r = await api('viajes_lista', fl);
      const viajes = r.viajes.filter(v => fl.estado || ['aprobado', 'facturado', 'pagado'].includes(v.estado));
      const filas = [['Fecha', 'Boleta', 'Camión', 'Chofer', 'Cliente', 'Material', 'Ruta', 'Km', 'Toneladas', 'Tarifa', 'Costo estimado', 'Ganancia estimada', 'Estado', 'Factura']];
      viajes.forEach(v => filas.push([fechaCorta(v.fecha), v.guia || '', v.camion, v.chofer || '', v.cliente || '', v.material || '', v.origen ? `${v.origen} → ${v.cliente}` : '',
        Number(v.km), v.toneladas != null ? Number(v.toneladas) : '', Number(v.tarifa), Number(v.costo_estimado), Number(v.tarifa) - Number(v.costo_estimado), ESTADOS[v.estado], v.factura || '']));
      const res = [['Camión', 'Viajes', 'Km', 'Ingresos', 'Costos', 'Ganancia', '₡ por km', 'km/L', 'Llantas+aceite por km']];
      (t?.ranking || []).forEach(c => res.push([c.nombre, c.viajes, Number(c.km), Number(c.ingresos), Number(c.costos), Number(c.ganancia), c.por_km ?? '', c.kml ?? '', c.llantas_aceite_km ?? '']));
      descargarExcel(`Transportes San Miguel ${f.desde} a ${f.hasta}`, [{ nombre: 'Viajes', filas }, { nombre: 'Por camión', filas: res }]);
    } catch (err) { toast(err.message, 'error'); }
    e.target.disabled = false;
  };
  await cargar();
}

function ranking(t) {
  if (!t.ranking.length) return '<div class="tarjeta" style="margin-top:14px"><div class="vacio">Todavía no hay viajes aprobados en este período.</div></div>';
  return `<h3 style="margin-top:18px">Ranking de camiones</h3><div class="rejilla">${t.ranking.map((c, i) => `
    <div class="tarjeta click ${c.alerta ? 'alerta' : i === 0 ? 'destacada' : ''}" data-cam="${c.id}">
      <div class="fila entre suave chico"><span>N.º ${i + 1}</span><span>${num(c.viajes)} viajes</span></div>
      <div style="font-weight:800;font-size:1.15rem;margin-top:2px">${esc(c.nombre)}</div>
      <div class="cifra-grande ${c.ganancia < 0 ? 'rojo' : c.alerta ? 'amarillo' : 'verde'}">${colones(c.ganancia)}</div>
      ${c.alerta ? `<div class="amarillo chico" style="font-weight:700">⚠ ${num(c.kml, 1)} km/L: ${c.alerta}% menos de lo normal</div>` : ''}
      <div class="suave chico">${c.por_km != null ? colones(c.por_km) + '/km' : '—/km'}${c.kml ? ` · ${num(c.kml, 1)} km/L` : ''}${c.llantas_aceite_km != null ? ` · llantas+aceite ${colones(c.llantas_aceite_km)}/km` : ''}</div>
    </div>`).join('')}</div>`;
}

function comparar(t) {
  return `<div class="tabla-caja" style="margin-top:14px"><table class="tabla"><thead><tr><th>Mes</th><th class="num">Ingresos</th><th class="num">Costos</th><th class="num">Ganancia</th><th class="num">vs mes anterior</th></tr></thead><tbody>
    ${t.por_mes.map((m, i) => {
      const prev = i ? t.por_mes[i - 1].ganancia : null;
      const c = prev ? Math.round((m.ganancia - prev) / Math.abs(prev) * 100) : null;
      return `<tr><td>${mesNombre(+m.mes.slice(5, 7) - 1)} ${m.mes.slice(0, 4)}</td><td class="num">${colones(m.ingresos)}</td><td class="num">${colones(m.costos)}</td>
        <td class="num ${m.ganancia < 0 ? 'rojo' : 'verde'}">${colones(m.ganancia)}</td><td class="num ${c > 0 ? 'verde' : c < 0 ? 'rojo' : ''}">${c === null ? '—' : (c > 0 ? '+' : '') + c + '%'}</td></tr>`;
    }).join('')}</tbody></table></div>`;
}
