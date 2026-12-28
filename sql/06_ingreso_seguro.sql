-- Transportes San Miguel · 06 · Ingreso seguro (versión 1.3.0)
-- AGREGA una tabla de ajustes con los minutos del cierre automático y mejora la entrada. No borra ni cambia viajes, diésel ni usuarios.
-- La versión 1.2.0 de la app sigue funcionando después de correr esto. Se puede correr más de una vez.
-- OJO: este archivo NO trae la función api completa. Cambia solo tres partes de la que esté en la base,
-- y se detiene sin tocar nada si no las encuentra. La última completa está en el archivo anterior o el siguiente.

create table if not exists public.ajustes (
  id int primary key default 1 check (id = 1),                  -- una sola fila para toda la empresa
  cierre_min int not null default 5 check (cierre_min in (5, 10, 15, 30))
);
alter table public.ajustes enable row level security;
insert into public.ajustes(id) values (1) on conflict (id) do nothing;

create or replace function public._cierre_min() returns int
language sql stable set search_path = public as $$
  select coalesce((select cierre_min from public.ajustes where id = 1), 5)
$$;

-- Para buscar igual con tilde o sin tilde
create or replace function public._sin_tildes(t text) returns text
language sql immutable set search_path = public as $$
  select translate(lower(coalesce(t, '')), 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunaeiouun')
$$;

create or replace function public.buscar_usuarios(p_texto text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v text := public._sin_tildes(regexp_replace(trim(coalesce(p_texto, '')), '\s+', ' ', 'g'));
begin
  if length(v) < 2 then return '[]'::jsonb; end if;
  v := replace(replace(replace(v, '\', ''), '%', ''), '_', '\_');
  if v = '' then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('usuario', usuario, 'nombre', nombre) order by nombre)
    from (select usuario, nombre from public.usuarios
          where activo and (public._sin_tildes(usuario) like v || '%' or public._sin_tildes(nombre) like '%' || v || '%')
          order by nombre limit 5) s), '[]'::jsonb);
end $$;

create or replace function public.login(p_usuario text, p_clave text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_u public.usuarios; v_usr text := lower(trim(coalesce(p_usuario, ''))); v_token text; v_fallos int;
begin
  delete from public.intentos_login where momento < now() - interval '1 day';
  select count(*) into v_fallos from public.intentos_login
    where usuario = v_usr and not ok and momento > now() - interval '15 minutes';
  if v_fallos >= 6 then
    return jsonb_build_object('ok', false, 'error', 'Demasiados intentos. Espere 15 minutos y vuelva a probar.');
  end if;
  select * into v_u from public.usuarios where usuario = v_usr and activo;
  if v_u.id is null or v_u.clave_hash <> crypt(coalesce(p_clave, ''), v_u.clave_hash) then
    insert into public.intentos_login(usuario, ok) values (v_usr, false);
    return jsonb_build_object('ok', false, 'error', 'Usuario o contraseña incorrectos.');
  end if;
  insert into public.intentos_login(usuario, ok) values (v_usr, true);
  v_token := encode(gen_random_bytes(32), 'hex');
  insert into public.sesiones(token, usuario_id) values (v_token, v_u.id);
  delete from public.sesiones where ultimo < now() - interval '12 hours';
  return jsonb_build_object('ok', true, 'token', v_token, 'perfil', public._perfil(v_u), 'cierre_min', public._cierre_min());
end $$;

-- El teléfono cierra a los minutos escogidos. Si no alcanzó a avisar (apagado o sin señal), la base descarta la sesión a las 12 horas.
do $$
declare
  v text := pg_get_functiondef('public.api(text, jsonb)'::regprocedure);
  c text[];
begin
  if position('seguridad_guardar' in v) > 0 then return; end if;   -- ya estaba puesto
  foreach c slice 1 in array array[
    ['s.ultimo > now() - interval ''60 days''',
     's.ultimo > now() - interval ''12 hours'''],
    ['return jsonb_build_object(''ok'', true, ''perfil'', public._perfil(v_u));' || E'\n\n  elsif a = ''salir'' then',
     'return jsonb_build_object(''ok'', true, ''perfil'', public._perfil(v_u), ''cierre_min'', public._cierre_min());' || E'\n\n  elsif a = ''salir'' then'],
    ['if a = ''catalogos'' then',
     $n$if a = 'seguridad_guardar' then
    if v_u.rol <> 'admin' then return jsonb_build_object('ok', false, 'error', 'Solo el administrador puede hacer esto.'); end if;
    if coalesce(public._n(p, 'cierre_min'), 0) not in (5, 10, 15, 30) then
      return jsonb_build_object('ok', false, 'error', 'Escoja los minutos.');
    end if;
    update public.ajustes set cierre_min = public._n(p, 'cierre_min')::int where id = 1;
    return jsonb_build_object('ok', true, 'cierre_min', public._cierre_min());

  elsif a = 'catalogos' then$n$]
  ] loop
    if (length(v) - length(replace(v, c[1], ''))) <> length(c[1]) then
      raise exception 'No se cambió nada: la función api no es la esperada (%)', left(c[1], 40);
    end if;
    v := replace(v, c[1], c[2]);
  end loop;
  execute v;
end $$;

do $$
declare f record;
begin
  execute 'revoke all on all tables in schema public from anon, authenticated, public';
  execute 'revoke all on all sequences in schema public from anon, authenticated, public';
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
  end loop;
  execute 'grant execute on function public.login(text, text) to anon, authenticated';
  execute 'grant execute on function public.buscar_usuarios(text) to anon, authenticated';
  execute 'grant execute on function public.api(text, jsonb) to anon, authenticated';
end $$;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
