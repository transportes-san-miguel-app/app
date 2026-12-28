// Service worker: guarda la app en el teléfono para que abra rápido y sin señal.
// El lector de fotos (carpeta lector/, 15 MB) se guarda aparte: ver js/lector.js.
// Al publicar una versión nueva, cambiar VERSION (y la de js/config.js).
const VERSION = '1.5.0';
const CACHE = 'tsm-' + VERSION;
const ARCHIVOS = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/main.js', 'js/config.js', 'js/api.js', 'js/util.js', 'js/datos.js', 'js/filtros.js', 'js/buscar.js', 'js/xlsx.js',
  'js/lector.js', 'js/lector_worker.js', 'js/boleta.js', 'lector/ort.min.js',
  'js/ui_login.js', 'js/cierre.js', 'js/ui_seguridad.js', 'js/ui_chofer.js', 'js/ui_tablero.js', 'js/ui_revisar.js', 'js/ui_viajes.js',
  'js/ui_camiones.js', 'js/ui_mant.js', 'js/ui_cobros.js', 'js/ui_mas.js', 'js/ui_mantener.js', 'js/fotos_viaje.js',
  'icons/logo_claro.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-192.png', 'icons/maskable-512.png',
  'icons/apple-touch-icon.png', 'icons/favicon-32.png', 'icons/favicon-48.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARCHIVOS.map(a => new Request(a, { cache: 'reload' })))));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('tsm-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('message', e => { if (e.data === 'activar') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // los datos siempre van al servidor
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request).catch(() =>
      e.request.mode === 'navigate' ? caches.match('index.html') : Response.error()))
  );
});
