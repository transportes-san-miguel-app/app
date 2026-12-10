# Transportes San Miguel

App instalable (PWA) para el control de camiones, choferes, viajes, diésel, mantenimiento, cobros y reportes.
Diseño B «Modo patio» (oscuro, botones grandes).

- **App:** JavaScript con módulos ES, sin compilar. Se publica tal cual (GitHub Pages).
- **Servidor:** Supabase (proyecto `transportes-san-miguel`). Todas las tablas tienen RLS y ninguna política:
  la app solo llama `login`, `buscar_usuarios` y `api(p_token, p)`, que revisan la sesión y el rol.
- **SQL:** carpeta `sql/` en orden (01 tablas, 02 funciones, 03 datos iniciales).
- **Roles:** administrador (todo) y chofer (sube viajes y diésel; solo ve su camión y sus viajes, sin precios).
- **Primer ingreso:** usuario `admin`, contraseña temporal `12345` (la app obliga a cambiarla).

## Publicar una versión nueva
1. Cambiar `VERSION` en `js/config.js` y en `sw.js` (si hay archivos nuevos, agregarlos a `ARCHIVOS` en `sw.js`).
2. Si hay SQL nuevo, correrlo primero en Supabase.
3. Subir a la rama `main`. En los teléfonos aparece «Hay una versión nueva · Actualizar ahora».

## Cambiar el ícono
Reemplazar los archivos de `icons/` con los mismos nombres y tamaños (192, 512, maskable, apple-touch-icon 180, favicon).
