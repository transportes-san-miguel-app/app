# Transportes San Miguel

App instalable (PWA) para el control de camiones, choferes, viajes, diésel, mantenimiento, cobros y reportes.
Diseño B «Modo patio» (oscuro, botones grandes).

- **App:** JavaScript con módulos ES, sin compilar. Se publica tal cual (GitHub Pages).
- **Servidor:** Supabase (proyecto `transportes-san-miguel`). Todas las tablas tienen RLS y ninguna política:
  la app solo llama `login`, `buscar_usuarios` y `api(p_token, p)`, que revisan la sesión y el rol.
- **SQL:** carpeta `sql/` en orden (01 tablas, 02 funciones, 03 datos iniciales, 04 boletas y tickets, 05 listas y buscador, 06 ingreso seguro, 07 mantenimientos, 08 fotos del administrador). La función `api` completa está en el más nuevo que la traiga (08); el 06 solo le cambia unas partes.
- **Roles:** administrador (todo) y chofer (sube viajes y diésel; solo ve su camión y sus viajes, sin precios). Un administrador con `tambien_chofer` cambia de modo con un botón; en modo chofer la base lo trata como chofer (`modo` en cada llamada).
- **Primer ingreso:** usuario `admin`, contraseña temporal `12345` (la app obliga a cambiarla).

## Lector de fotos (gratis, dentro del teléfono)
- `js/lector.js` descarga una sola vez las piezas de `lector/` (15 MB) y las guarda en la caja `lector-tsm-1`, que no se borra con las versiones.
- `js/lector_worker.js` busca el texto impreso, endereza la foto y lee; `js/boleta.js` saca folio, peso, placa, fecha y material del ticket.
- Las fotos no salen a ningún otro servicio. La letra a mano no se lee.
- Piezas libres: modelos PP-OCRv3 de PaddleOCR (licencia Apache 2.0) y onnxruntime-web 1.17.3 (licencia MIT).
- Si se cambian archivos de `lector/`, subir también el número de la caja en `js/lector.js`.

## Publicar una versión nueva
1. Cambiar `VERSION` en `js/config.js` y en `sw.js` (si hay archivos nuevos, agregarlos a `ARCHIVOS` en `sw.js`).
2. Si hay SQL nuevo, correrlo primero en Supabase.
3. Subir a la rama `main`. En los teléfonos aparece «Hay una versión nueva · Actualizar ahora».

## Cambiar el ícono
Reemplazar los archivos de `icons/` con los mismos nombres y tamaños (192, 512, maskable, apple-touch-icon 180, favicon).
