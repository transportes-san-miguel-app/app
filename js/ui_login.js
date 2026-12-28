// Entrada con usuario y contraseña propios (como en Cajuelas):
// al escribir el nombre aparecen solo las coincidencias; se escoge y queda fijo.
import { rpc, api, sesion } from './api.js';
import { $, esc, db, toast, borrador } from './util.js';
import { VERSION } from './config.js';
import { anotarActividad, ponerMinutos } from './cierre.js';
import { olvidar } from './datos.js';

export function pantallaEntrada(listo, cerrada = false) {
  const anterior = db.get('ultimo_usuario'); // {usuario, nombre, id}
  let elegido = anterior;
  const app = $('#app');

  function pintar() {
    app.innerHTML = `<div class="pantalla-entrada"><div class="caja-entrada">
      <img class="logo" src="icons/logo_claro.png" alt="San Miguel">
      <h1>TRANSPORTES</h1>
      ${cerrada ? `<div class="aviso-banda">🔒 Se cerró por seguridad.${elegido?.id && borrador.hayDe(elegido.id) ? ' Lo que llevaba a medias está guardado.' : ''}</div>` : ''}
      <form id="f-entrar" class="tarjeta" autocomplete="off" novalidate>
        <div class="campo" style="margin-bottom:14px"><span>Usuario</span>
          ${elegido
            ? `<div class="usuario-fijo"><div><b>${esc(elegido.nombre)}</b><div class="suave chico">${esc(elegido.usuario)}</div></div>
               <button type="button" class="btn chico" id="otro">Cambiar</button></div>`
            : `<input type="text" id="buscar" placeholder="Escriba su nombre" autocapitalize="none" autocorrect="off" spellcheck="false">
               <div id="sug"></div>`}
        </div>
        <div class="campo"><span>Contraseña</span>
          <div class="clave-caja"><input type="password" id="clave" autocomplete="current-password" ${elegido ? '' : 'disabled'} placeholder="${elegido ? '' : 'Primero escoja su usuario'}">
          <button type="button" id="ver" aria-label="Ver contraseña">👁</button></div>
        </div>
        <button class="btn primario grande ancho" style="margin-top:18px" id="entrar" ${elegido ? '' : 'disabled'}>Entrar</button>
      </form>
      <p class="suave chico" style="text-align:center;margin-top:16px">¿Olvidó la contraseña? Pídale al administrador que le asigne una nueva.<br>Versión ${VERSION}</p>
    </div></div>`;

    $('#ver').onclick = () => { const c = $('#clave'); c.type = c.type === 'password' ? 'text' : 'password'; };
    if (elegido) {
      $('#otro').onclick = () => { elegido = null; db.del('ultimo_usuario'); pintar(); $('#buscar').focus(); };
      setTimeout(() => $('#clave').focus(), 50);
    } else {
      const inp = $('#buscar'), sug = $('#sug');
      let t, ultimo = '', lista = [];
      const elegir = u => { elegido = u; pintar(); };
      inp.addEventListener('input', () => {
        clearTimeout(t);
        const v = inp.value.trim();
        if (v.length < 2) { sug.innerHTML = ''; lista = []; return; }
        t = setTimeout(async () => {
          if (v === ultimo) return;
          ultimo = v;
          try {
            lista = await rpc('buscar_usuarios', { p_texto: v });
            if (inp.value.trim() !== v) return;
            sug.innerHTML = lista.length
              ? `<div class="sugerencias">${lista.map((u, i) => `<button type="button" data-i="${i}"><b>${esc(u.nombre)}</b> <span class="suave chico">· ${esc(u.usuario)}</span></button>`).join('')}</div>`
              : `<p class="suave chico">No aparece ningún usuario con ese nombre.</p>`;
            sug.querySelectorAll('[data-i]').forEach(b => b.onclick = () => elegir(lista[b.dataset.i]));
          } catch (e) { sug.innerHTML = `<p class="rojo chico">${esc(e.message)}</p>`; }
        }, 250);
      });
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); if (lista.length === 1) elegir(lista[0]); } });
    }

    $('#f-entrar').onsubmit = async e => {
      e.preventDefault();
      if (!elegido) return;
      const clave = $('#clave').value;
      if (!clave) { toast('Escriba la contraseña', 'error'); return; }
      const b = $('#entrar'); b.disabled = true; b.textContent = 'Entrando…';
      try {
        const r = await rpc('login', { p_usuario: elegido.usuario, p_clave: clave });
        if (!r.ok) throw new Error(r.error);
        const mismo = anterior?.usuario === r.perfil.usuario;
        if (!mismo) { olvidar(); db.del('catalogos'); }
        db.set('ultimo_usuario', { usuario: r.perfil.usuario, nombre: r.perfil.nombre, id: r.perfil.id });
        ponerMinutos(r.cierre_min); anotarActividad(true);
        sesion.guardar(r.token, r.perfil);
        // Pide al teléfono no borrar lo guardado cuando le falte espacio
        navigator.storage?.persist?.().catch(() => {});
        if (!(cerrada && mismo)) location.hash = '#/'; // si se cerró sola, sigue en la misma pantalla
        listo();
      } catch (err) {
        toast(err.message, 'error');
        b.disabled = false; b.textContent = 'Entrar';
        $('#clave').select();
      }
    };
  }
  pintar();
}

export function pantallaCambiarClave(listo) {
  const p = sesion.perfil;
  $('#app').innerHTML = `<div class="pantalla-entrada"><div class="caja-entrada">
    <img class="logo" src="icons/logo_claro.png" alt="San Miguel" style="width:50%">
    <form id="f-clave" class="tarjeta" novalidate>
      <h2>Hola, ${esc(p.nombre)}</h2>
      <p class="suave">Por seguridad, cambie la contraseña temporal por una suya antes de seguir.</p>
      <div class="campos">
        <label class="campo"><span>Contraseña actual (la temporal)</span><input type="password" id="actual" autocomplete="current-password"></label>
        <label class="campo"><span>Contraseña nueva (mínimo 4 caracteres)</span><input type="password" id="nueva" autocomplete="new-password"></label>
        <label class="campo"><span>Repita la contraseña nueva</span><input type="password" id="repetir" autocomplete="new-password"></label>
      </div>
      <button class="btn primario grande ancho" style="margin-top:18px">Guardar y entrar</button>
      <button type="button" class="btn ancho" style="margin-top:10px" id="salir">Salir</button>
    </form></div></div>`;
  $('#actual').focus();
  $('#salir').onclick = async () => { try { await api('salir'); } catch {} sesion.borrar(); listo(); };
  $('#f-clave').onsubmit = async e => {
    e.preventDefault();
    const actual = $('#actual').value, nueva = $('#nueva').value;
    if (nueva !== $('#repetir').value) { toast('Las contraseñas nuevas no coinciden', 'error'); return; }
    try {
      const r = await api('cambiar_clave', { actual, nueva });
      sesion.perfilNuevo(r.perfil);
      toast('Contraseña cambiada');
      listo();
    } catch (err) { toast(err.message, 'error'); }
  };
}
