// Entiende lo que dice el ticket de báscula a partir de los textos leídos de la foto.
// Regla: si un dato no es seguro, se deja vacío o se marca para revisar. Nunca se inventa.
import { leerNumero } from './util.js';

// Kilos a toneladas: un camión nunca pesa más de 200 toneladas, así que un número mayor viene en kilos.
export function aToneladas(v) {
  const n = typeof v === 'number' ? v : leerNumero(v);
  if (n === null || !(n > 0)) return null;
  return Math.round((n > 200 ? n / 1000 : n) * 1000) / 1000;
}

const plano = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

// Hora escrita de muchas formas: 9:20, 920, 9.20 pm, 14:05 → "HH:MM"
export function leerHora(txt) {
  const s = String(txt ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  const m = s.match(/^(\d{1,2})(?:[:.,h ]\s?(\d{2}))?\s*([ap])?\.?\s?m?\.?$/) || s.match(/^(\d{1,2})(\d{2})\s*([ap])?\.?\s?m?\.?$/);
  if (!m) return null;
  let h = +m[1]; const min = +(m[2] || 0);
  if (m[3] === 'p' && h < 12) h += 12;
  if (m[3] === 'a' && h === 12) h = 0;
  if (h > 23 || min > 59) return null;
  return String(h).padStart(2, '0') + ':' + String(min).padStart(2, '0');
}

// Todas las lecturas posibles de un peso (a veces se pierde la coma: 5588 → 55,88)
function pesos(t) {
  const s = t.replace(/\s/g, '').replace(/T[O0]\.?$/i, '').replace(/^T[O0]/i, '');
  if (!/^\d[\d.,:]*$/.test(s)) return [];
  const limpio = s.replace(/[:,]/g, '.').replace(/\.$/, ''), res = [];
  const mas = (v, seguro) => { if (v >= 3 && v <= 90) res.push({ v: Math.round(v * 1000) / 1000, seguro }); };
  if (/^\d{1,2}\.\d{1,3}$/.test(limpio)) mas(+limpio, true);
  else if (/^\d{4,5}$/.test(limpio)) { mas(+limpio / 1000, true); mas(+limpio / 100, false); }
  return res;
}

// Número rojo de la boleta: cuatro dígitos sueltos. Es solo una sugerencia que el chofer confirma.
export function numeroBoleta(textos) {
  if (!textos.some(x => plano(x.t).includes('boleta') || plano(x.t).includes('agregado'))) return null;
  const c = [...new Set(textos.map(x => x.t.replace(/\s/g, '').replace(/^N[o°º]?[.:]?/i, '')).filter(t => /^\d{4}$/.test(t) && !/^20[2-4]\d$/.test(t)))];
  return c.length === 1 ? c[0] : null;
}

export function entenderTicket(textos, { placa = '', materiales = [] } = {}) {
  const r = { esTicket: false, folio: null, toneladas: null, placa: null, fecha: null, material_id: null, revisar: [] };
  const ts = textos.map(x => ({ ...x, p: plano(x.t) }));
  const pistas = ['bascula', 'bruto', 'tara', 'neto', 'folio', 'proveed', 'pedido'].filter(k => ts.some(x => x.p.includes(k))).length;
  r.esTicket = pistas >= 2;
  if (!r.esTicket) return r;

  // Lo que está a la derecha de un rótulo, en el mismo renglón (sigue la inclinación del papel)
  const aLaDerecha = (rot, largo = 9) => {
    const g = rot.g || 0;
    return ts.filter(x => x !== rot && x.x > rot.x).map(x => {
      const dx = x.x - rot.x, dy = x.y - (rot.y + Math.tan(g) * dx);
      return { x, dx: dx - rot.w / 2 - x.w / 2, dy: Math.abs(dy) };
    }).filter(o => o.dy < rot.h * 0.75 && o.dx < rot.h * largo).sort((a, b) => a.dx - b.dx).map(o => o.x);
  };

  // Folio
  const rf = ts.find(x => /^n[o0]?f[o0]?[a-z]{1,3}[o0]/.test(x.p));
  if (rf) {
    const pegado = rf.t.match(/(\d{6,9}|MANUAL)\s*$/i);
    const v = pegado ? pegado[1] : aLaDerecha(rf).map(x => x.t.replace(/\s/g, '')).find(t => /^(\d{5,9}|MANUAL)$/i.test(t));
    if (v) r.folio = v.toUpperCase();
  }
  if (!r.folio) {
    const c = [...new Set(ts.map(x => x.t.replace(/\s/g, '')).filter(t => /^6\d{7}$/.test(t)))];
    if (c.length === 1) { r.folio = c[0]; r.revisar.push('folio'); }
  }

  // Peso: se busca bruto − tara = neto, que confirma los tres números
  const nums = ts.flatMap(x => pesos(x.t).map(p => ({ ...p, x })));
  let mejor = null;
  for (const b of nums) for (const t of nums) {
    if (t.x === b.x || b.v < 12 || t.v < 5 || t.v > 30 || t.v >= b.v) continue;
    for (const n of nums) {
      if (n.x === b.x || n.x === t.x || n.v < 3 || Math.abs(b.v - t.v - n.v) > 0.006) continue;
      // Van en orden: bruto, tara, neto; y en el mismo renglón
      if (!(b.x.x < t.x.x && t.x.x < n.x.x)) continue;
      const pts = [b, t, n].filter(q => q.seguro).length;
      if (!mejor || pts > mejor.pts) mejor = { v: n.v, pts };
    }
  }
  if (mejor) r.toneladas = mejor.v;
  else {
    // Sin la resta: el neto se repite en la columna Total
    const veces = {};
    nums.filter(n => n.seguro && n.v >= 8).forEach(n => { (veces[n.v] ||= new Set()).add(n.x); });
    const rep = Object.entries(veces).filter(([, s]) => s.size >= 2);
    if (rep.length === 1) { r.toneladas = +rep[0][0]; r.revisar.push('toneladas'); }
  }

  // Placa
  const mia = plano(placa).replace(/^[a-z]+/, '');
  const digitos = ts.map(x => x.p.replace(/^[a-z]+/, ''));
  if (mia && digitos.includes(mia)) r.placa = mia;
  else {
    // Seis números que no sean los del proveedor
    const prov = ts.filter(x => x.p.includes('provee')).flatMap(x => aLaDerecha(x, 14).slice(0, 1));
    const c = [...new Set(ts.filter(x => !prov.includes(x) && /^\d{6}$/.test(x.p)).map(x => x.p))];
    if (c.length === 1) r.placa = c[0];
  }

  // Fecha del ticket (no la del sello)
  const fecha = t => {
    const m = t.replace(/\s/g, '').match(/(\d{2})[./-]?(\d{2})[./-]?(20\d{2})/);
    if (!m || +m[1] < 1 || +m[1] > 31 || +m[2] < 1 || +m[2] > 12) return null;
    return `${m[3]}-${m[2]}-${m[1]}`;
  };
  const rd = ts.find(x => x.p.startsWith('fecha'));
  if (rd) r.fecha = fecha(rd.t) || aLaDerecha(rd).map(x => fecha(x.t)).find(Boolean) || null;

  // Material: el nombre más largo del catálogo que aparezca completo
  const ms = materiales.map(m => ({ id: m.id, p: plano(m.nombre) })).filter(m => m.p.length >= 4 && ts.some(x => x.p.replace(/^\d+/, '') === m.p))
    .sort((a, b) => b.p.length - a.p.length);
  if (ms.length) r.material_id = ms[0].id;
  return r;
}
