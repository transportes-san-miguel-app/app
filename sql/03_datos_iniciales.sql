-- Transportes San Miguel · 03 · Datos iniciales
-- Primer administrador: usuario "admin", contraseña temporal 12345 (la app obliga a cambiarla al entrar).
insert into public.usuarios(usuario, nombre, rol, clave_hash, debe_cambiar)
select 'admin', 'Administrador', 'admin', extensions.crypt('12345', extensions.gen_salt('bf', 10)), true
where not exists (select 1 from public.usuarios where usuario = 'admin');

-- Materiales de partida (se pueden cambiar en Más › Clientes, rutas y materiales)
insert into public.materiales(nombre) values ('Polvo'), ('Quinta'), ('Caliza')
on conflict (nombre) do nothing;
