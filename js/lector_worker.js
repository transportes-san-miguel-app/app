// Lector de letra impresa. Corre aparte (worker) para no trabar la pantalla.
// Usa los modelos libres PP-OCRv3 con onnxruntime-web; todo pasa en el teléfono, nada se envía a otro servicio.
import * as ort from '../lector/ort.min.js';

let detectar = null, leer = null, letras = null;

async function preparar({ motor, modeloDetectar, modeloLeer, listaLetras }) {
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  const url = URL.createObjectURL(new Blob([motor], { type: 'application/wasm' }));
  ort.env.wasm.wasmPaths = { 'ort-wasm-simd.wasm': url, 'ort-wasm.wasm': url };
  const op = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
  detectar = await ort.InferenceSession.create(new Uint8Array(modeloDetectar), op);
  leer = await ort.InferenceSession.create(new Uint8Array(modeloLeer), op);
  letras = listaLetras;
  URL.revokeObjectURL(url);
}

// ===== Imagen: {d: RGBA, w, h} =====
function girar90(im) { // a la derecha
  const { d, w, h } = im;
  const a = new Uint32Array(d.buffer, d.byteOffset, w * h), b = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) b[x * h + (h - 1 - y)] = a[y * w + x];
  return { d: new Uint8ClampedArray(b.buffer), w: h, h: w };
}
const girar = (im, veces) => { for (let i = 0; i < veces; i++) im = girar90(im); return im; };

function punto(im, x, y, c) { // muestreo suave
  x = Math.max(0, Math.min(im.w - 1.001, x)); y = Math.max(0, Math.min(im.h - 1.001, y));
  const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = (y0 * im.w + x0) * 4 + c, f = im.w * 4;
  return (im.d[i] * (1 - fx) + im.d[i + 4] * fx) * (1 - fy) + (im.d[i + f] * (1 - fx) + im.d[i + f + 4] * fx) * fy;
}

// ===== Dónde hay texto =====
async function cajas(im, maximo) {
  const k = maximo / Math.max(im.w, im.h);
  const W = Math.max(32, Math.round(im.w * k / 32) * 32), H = Math.max(32, Math.round(im.h * k / 32) * 32);
  const t = new Float32Array(3 * W * H), prom = [0.485, 0.456, 0.406], desv = [0.229, 0.224, 0.225];
  const sx = im.w / W, sy = im.h / H;
  for (let c = 0; c < 3; c++) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    t[c * W * H + y * W + x] = (punto(im, (x + .5) * sx - .5, (y + .5) * sy - .5, 2 - c) / 255 - prom[c]) / desv[c];
  }
  const r = await detectar.run({ [detectar.inputNames[0]]: new ort.Tensor('float32', t, [1, 3, H, W]) });
  const p = r[detectar.outputNames[0]].data;
  const visto = new Uint8Array(W * H), pila = new Int32Array(W * H), res = [];
  for (let s = 0; s < W * H; s++) {
    if (visto[s] || p[s] < 0.3) continue;
    let n = 0, fin = 0, suma = 0, mx = 0, my = 0;
    pila[fin++] = s; visto[s] = 1;
    while (n < fin) {
      const q = pila[n++], x = q % W, y = (q / W) | 0;
      suma += p[q]; mx += x; my += y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy;
        if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
        const v = Y * W + X;
        if (!visto[v] && p[v] >= 0.3) { visto[v] = 1; pila[fin++] = v; }
      }
    }
    if (n < 12 || suma / n < 0.5) continue;
    // Rectángulo inclinado que mejor encierra la mancha
    mx /= n; my /= n;
    let mejor = null;
    const probar = g => {
      const co = Math.cos(g), se = Math.sin(g);
      let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
      for (let i = 0; i < n; i++) {
        const x = pila[i] % W - mx, y = ((pila[i] / W) | 0) - my, a = x * co + y * se, b = y * co - x * se;
        if (a < a0) a0 = a; if (a > a1) a1 = a; if (b < b0) b0 = b; if (b > b1) b1 = b;
      }
      const area = (a1 - a0 + 1) * (b1 - b0 + 1);
      if (!mejor || area < mejor.area * 0.995) mejor = { area, g, a0, a1, b0, b1 };
    };
    for (let g = 0; g <= 20; g += 2) { probar(g * Math.PI / 180); if (g) probar(-g * Math.PI / 180); }
    const { g, a0, a1, b0, b1 } = mejor, co = Math.cos(g), se = Math.sin(g);
    let an = a1 - a0 + 1, al = b1 - b0 + 1;
    if (Math.min(an, al) < 3) continue;
    const mas = an * al * 1.6 / (2 * (an + al)); // la mancha es más angosta que el texto
    const ca = (a0 + a1) / 2, cb = (b0 + b1) / 2;
    res.push({
      x: (mx + ca * co - cb * se + .5) * sx, y: (my + ca * se + cb * co + .5) * sy,
      w: (an + 2 * mas) * sx, h: (al + 2 * mas) * sy, g,
    });
  }
  return res;
}

// ===== Qué dice cada caja =====
async function texto(im, b) {
  const H = 48, w = Math.max(16, Math.min(1200, Math.round(H * b.w / b.h))), W = Math.max(320, w);
  const t = new Float32Array(3 * H * W), co = Math.cos(b.g), se = Math.sin(b.g);
  for (let y = 0; y < H; y++) for (let x = 0; x < w; x++) {
    const a = ((x + .5) / w - .5) * b.w, v = ((y + .5) / H - .5) * b.h;
    const px = b.x + a * co - v * se, py = b.y + a * se + v * co;
    for (let c = 0; c < 3; c++) t[(c * H + y) * W + x] = punto(im, px, py, 2 - c) / 127.5 - 1;
  }
  const r = await leer.run({ [leer.inputNames[0]]: new ort.Tensor('float32', t, [1, 3, H, W]) });
  const o = r[leer.outputNames[0]], [, T, N] = o.dims;
  let s = '', suma = 0, n = 0, antes = -1;
  for (let i = 0; i < T; i++) {
    let m = 0, mv = -1;
    for (let j = 0; j < letras.length; j++) { const v = o.data[i * N + letras[j][0]]; if (v > mv) { mv = v; m = j; } }
    if (m !== antes && m !== 0) { s += letras[m][1]; suma += mv; n++; }
    antes = m;
  }
  return { t: s.trim(), c: n ? suma / n : 0 };
}

// Prueba unas cajas largas para saber cuál lado va hacia arriba
async function puntaje(im, lista) {
  const l = [...lista].filter(b => b.w > b.h * 2).sort((a, b) => b.w / b.h - a.w / a.h).slice(0, 8);
  let s = 0;
  for (const b of l) { const r = await texto(im, b); if (r.t.length >= 3) s += r.c * Math.min(r.t.length, 12); }
  return s;
}

async function procesar(im, avance) {
  let cs = await cajas(im, 960);
  const paradas = cs.filter(b => b.h > b.w * 1.5).length, acostadas = cs.filter(b => b.w > b.h * 1.5).length;
  const opciones = paradas > acostadas ? [1, 3] : [0, 2];
  avance(20);
  let mejor = null;
  for (const v of opciones) {
    const g = girar(im, v), c = await cajas(g, 960), p = await puntaje(g, c);
    if (!mejor || p > mejor.p) mejor = { v, g, p };
  }
  avance(45);
  const g = mejor.g;
  cs = await cajas(g, 1600);
  const res = [];
  for (let i = 0; i < cs.length; i++) {
    const r = await texto(g, cs[i]);
    if (r.t && r.c > 0.5) res.push({ ...r, x: cs[i].x, y: cs[i].y, w: cs[i].w, h: cs[i].h, g: cs[i].g });
    avance(45 + Math.round(55 * (i + 1) / cs.length));
  }
  return { giro: mejor.v, textos: res };
}

onmessage = async e => {
  const { id, tipo, datos } = e.data;
  try {
    if (tipo === 'preparar') { await preparar(datos); postMessage({ id, ok: true }); return; }
    const r = await procesar({ d: datos.d, w: datos.w, h: datos.h }, p => postMessage({ id, avance: p }));
    postMessage({ id, ok: true, r });
  } catch (err) { postMessage({ id, error: String(err?.message || err) }); }
};
