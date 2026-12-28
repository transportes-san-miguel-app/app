// Más › Seguridad (solo administradores): minutos para el cierre automático.
import { api } from './api.js';
import { toast } from './util.js';
import { minutosCierre, ponerMinutos } from './cierre.js';

export async function seguridad(el) {
  let min = (await api('yo')).cierre_min || minutosCierre();
  el.innerHTML = `<div class="chofer-max"><a href="#/mas" class="suave" style="text-decoration:none">‹ Más</a>
    <h1 style="margin-top:6px">Seguridad</h1>
    <div class="tarjeta"><h3>Cerrar la sesión sola</h3>
      <p class="suave">Si alguien deja la app sin usar o minimizada, pide la contraseña después de:</p>
      <div class="minutos">${[5, 10, 15, 30].map(n => `<button type="button" data-min="${n}"><b>${n}</b>min</button>`).join('')}</div>
      <p class="suave chico">Vale para todos los teléfonos. Lo que el chofer lleve a medias queda guardado.</p>
      <button class="btn primario grande ancho" id="guardar">Guardar</button></div></div>`;
  const marcar = () => el.querySelectorAll('[data-min]').forEach(b => b.classList.toggle('activo', +b.dataset.min === min));
  el.querySelectorAll('[data-min]').forEach(b => b.onclick = () => { min = +b.dataset.min; marcar(); });
  marcar();
  el.querySelector('#guardar').onclick = async e => {
    const btn = e.target; btn.disabled = true;
    try { ponerMinutos((await api('seguridad_guardar', { cierre_min: min })).cierre_min); toast('Guardado'); }
    catch (err) { toast(err.message, 'error'); }
    btn.disabled = false;
  };
}
