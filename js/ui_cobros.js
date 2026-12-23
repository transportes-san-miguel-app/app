// Cuentas por cobrar: viajes aprobados y facturados por cliente (administrador)
import { api } from './api.js';
import { esc, colones, num, fechaCorta, badge, toast, formulario, hoy } from './util.js';
import { descargarExcel } from './xlsx.js';

export async function render(el) {
  const r = await api('viajes_lista', { estado: 'por_cobrar', desde: '2000-01-01', hasta: hoy() });
  const marcados = new Set();
  const grupos = {};
  r.viajes.forEach(v => { (grupos[v.cliente || 'Sin cliente'] ||= []).push(v); });
  const hoyD = new Date(hoy());
  const dias = f => Math.round((hoyD - new Date(f)) / 864e5);

  function pintar() {
    const total = r.viajes.reduce((s, v) => s + Number(v.tarifa), 0);
    const sel = r.viajes.filter(v => marcados.has(v.id));
    el.innerHTML = `<div class="encabezado"><h1>Cobros</h1><button class="btn verde chico" id="excel">Excel</button></div>
      <div class="tarjeta"><div class="etiqueta">Por cobrar</div><div class="cifra-grande amarillo">${colones(total)}</div>
        <div class="suave chico">${r.viajes.length} viajes aprobados o facturados sin pagar</div></div>
      <div class="fila" style="margin:14px 0;position:sticky;top:70px;z-index:5;background:var(--fondo);padding:6px 0">
        <span class="suave">${sel.length ? `${sel.length} marcados · ${colones(sel.reduce((s, v) => s + Number(v.tarifa), 0))}` : 'Marque los viajes para facturar o registrar el pago'}</span>
        <button class="btn chico" id="facturar" ${sel.length ? '' : 'disabled'}>Marcar facturado</button>
        <button class="btn primario chico" id="pagar" ${sel.length ? '' : 'disabled'}>Marcar pagado</button></div>
      ${!r.viajes.length ? '<div class="tarjeta"><div class="vacio">No hay nada pendiente de cobro. 🎉</div></div>' : ''}
      ${Object.entries(grupos).map(([cli, vs]) => `<div class="tarjeta">
        <div class="fila entre"><label class="check" style="padding:0"><input type="checkbox" data-grupo="${esc(cli)}" ${vs.every(v => marcados.has(v.id)) ? 'checked' : ''}> <b style="font-size:1.1rem">${esc(cli)}</b></label>
          <b>${colones(vs.reduce((s, v) => s + Number(v.tarifa), 0))}</b></div>
        <div class="suave chico" style="margin-bottom:6px">${vs.length} viajes · el más viejo de hace ${dias(vs.reduce((m, v) => v.fecha < m ? v.fecha : m, vs[0].fecha))} días</div>
        ${vs.map(v => `<label class="fila entre" style="padding:8px 0;border-top:1px solid var(--borde);cursor:pointer">
          <span class="fila"><input type="checkbox" data-id="${v.id}" ${marcados.has(v.id) ? 'checked' : ''} style="width:20px;height:20px;accent-color:var(--acento)">
          <span>${fechaCorta(v.fecha)} · ${esc(v.camion)} · ${esc(v.material || '')}${v.guia ? ' · boleta ' + esc(v.guia) : ''}${v.factura ? ' · fact. ' + esc(v.factura) : ''}</span></span>
          <span class="fila">${badge(v.estado)} <b>${colones(v.tarifa)}</b></span></label>`).join('')}
      </div>`).join('')}`;
    el.querySelectorAll('[data-id]').forEach(c => c.onchange = () => { c.checked ? marcados.add(+c.dataset.id) : marcados.delete(+c.dataset.id); pintar(); });
    el.querySelectorAll('[data-grupo]').forEach(c => c.onchange = () => {
      grupos[c.dataset.grupo].forEach(v => c.checked ? marcados.add(v.id) : marcados.delete(v.id)); pintar();
    });
    el.querySelector('#facturar').onclick = async () => {
      const f = await formulario('Marcar facturado', [{ k: 'factura', label: 'Número de factura (opcional)' }]);
      if (f) cambiar('facturado', f.factura);
    };
    el.querySelector('#pagar').onclick = () => cambiar('pagado');
    el.querySelector('#excel').onclick = () => {
      const filas = [['Cliente', 'Fecha', 'Días', 'Camión', 'Material', 'Boleta', 'Factura', 'Estado', 'Monto']];
      r.viajes.forEach(v => filas.push([v.cliente || '', fechaCorta(v.fecha), dias(v.fecha), v.camion, v.material || '', v.guia || '', v.factura || '', v.estado, Number(v.tarifa)]));
      descargarExcel('Por cobrar ' + hoy(), [{ nombre: 'Por cobrar', filas }]);
    };
  }
  async function cambiar(estado, factura) {
    try {
      const x = await api('viajes_estado', { ids: [...marcados], estado, factura });
      toast(`${x.n} viajes marcados como ${estado}`);
      render(el);
    } catch (e) { toast(e.message, 'error'); }
  }
  pintar();
}
