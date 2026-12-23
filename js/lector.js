// Lector gratis de fotos: descarga las piezas una sola vez, las guarda en el teléfono y lee sin señal.
// La caja de guardado es aparte de la versión de la app, para no volver a descargar en cada actualización.
const CAJA = 'lector-tsm-1';
const PIEZAS = { motor: 'lector/motor.wasm.gz', modeloDetectar: 'lector/detectar.onnx.gz', modeloLeer: 'lector/leer.onnx.gz' };
const LETRAS = 'lector/letras.json';
export const PESO_MB = 15;

let obrero = null, listo = null, sig = 0;
const espera = new Map();

export function sePuedeLeer() {
  return 'Worker' in window && 'DecompressionStream' in window && 'WebAssembly' in window && 'caches' in window;
}
export async function yaDescargado() {
  if (!sePuedeLeer()) return false;
  try {
    const c = await caches.open(CAJA);
    for (const u of [...Object.values(PIEZAS), LETRAS]) if (!await c.match(u)) return false;
    return true;
  } catch { return false; }
}

async function descargar(avance) {
  const c = await caches.open(CAJA);
  const total = PESO_MB * 1024 * 1024;
  let bajado = 0;
  for (const u of [...Object.values(PIEZAS), LETRAS]) {
    if (await c.match(u)) continue;
    let r;
    try { r = await fetch(u); } catch { throw new Error('No hay señal para descargar el lector.'); }
    if (!r.ok) throw new Error('No se pudo descargar el lector.');
    const partes = [], rd = r.body.getReader();
    try {
      for (;;) {
        const { done, value } = await rd.read();
        if (done) break;
        partes.push(value); bajado += value.length;
        avance && avance('descarga', Math.min(99, Math.round(bajado / total * 100)));
      }
    } catch { throw new Error('Se cortó la descarga del lector.'); }
    await c.put(u, new Response(new Blob(partes)));
  }
}
async function abrir(u) {
  const c = await caches.open(CAJA), r = await c.match(u);
  return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

function pedir(tipo, datos, pasar = [], avance) {
  return new Promise((res, rej) => {
    const id = ++sig;
    espera.set(id, { res, rej, avance });
    obrero.postMessage({ id, tipo, datos }, pasar);
  });
}
function apagar(msg) {
  obrero?.terminate(); obrero = null; listo = null;
  espera.forEach(e => e.rej(new Error(msg))); espera.clear();
}

export function prepararLector(avance) {
  if (!sePuedeLeer()) return Promise.reject(new Error('Este teléfono no puede leer fotos. Llene los datos a mano.'));
  if (!listo) {
    listo = (async () => {
      await descargar(avance);
      avance && avance('abrir', 0);
      const c = await caches.open(CAJA);
      const [motor, modeloDetectar, modeloLeer] = await Promise.all(Object.values(PIEZAS).map(abrir));
      const listaLetras = await (await c.match(LETRAS)).json();
      obrero = new Worker(new URL('lector_worker.js', import.meta.url), { type: 'module' });
      obrero.onmessage = ({ data }) => {
        const e = espera.get(data.id); if (!e) return;
        if (data.avance !== undefined) { e.avance && e.avance('leer', data.avance); return; }
        espera.delete(data.id);
        data.ok ? e.res(data.r) : e.rej(new Error(data.error));
      };
      obrero.onerror = () => apagar('El lector falló.');
      await pedir('preparar', { motor, modeloDetectar, modeloLeer, listaLetras }, [motor, modeloDetectar, modeloLeer]);
    })();
    listo.catch(() => { obrero?.terminate(); obrero = null; listo = null; });
  }
  return listo;
}

// Devuelve { giro: cuartos de vuelta a la derecha, textos: [...] }
export async function leerFoto(lienzo, avance) {
  await prepararLector(avance);
  const im = lienzo.getContext('2d').getImageData(0, 0, lienzo.width, lienzo.height);
  const reloj = setTimeout(() => apagar('La lectura duró demasiado.'), 90000);
  try {
    return await pedir('leer', { d: im.data, w: im.width, h: im.height }, [im.data.buffer], avance);
  } finally { clearTimeout(reloj); }
}
