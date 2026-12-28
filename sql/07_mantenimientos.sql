-- Transportes San Miguel · 07 · Mantenimientos del administrador (versión 1.4.0)
-- AGREGA: administradores que también son choferes, tipo de licencia, administrador principal, historial de cambios, cambio de chofer por camión y km/tarifas en lista.
-- No borra nada ni toca viajes, diésel ni montos. Solo marca como «principal» al administrador más antiguo (1 fila).
-- Correr después del 06: trae la función api completa, con lo del ingreso seguro incluido.
-- La versión anterior de la app sigue funcionando después de correr esto. Se puede correr más de una vez.

alter table public.usuarios add column if not exists licencia_tipo text;
alter table public.usuarios add column if not exists principal boolean not null default false;  -- ve el historial de cambios
alter table public.usuarios add column if not exists tambien_chofer boolean not null default false;  -- administrador que además maneja
update public.usuarios set principal = true
  where id = (select id from public.usuarios where rol = 'admin' and activo order by id limit 1)
    and not exists (select 1 from public.usuarios where principal);

create table if not exists public.cambios (
  id bigint generated always as identity primary key,
  momento timestamptz not null default now(),
  usuario_id bigint references public.usuarios(id) on delete set null,
  quien text not null,
  tabla text not null,
  registro_id bigint,
  accion text not null check (accion in ('nuevo','cambio','borrado')),
  titulo text not null,
  detalle jsonb not null default '[]'   -- [{campo, antes, ahora}]
);
alter table public.cambios enable row level security;

create or replace function public._perfil(u public.usuarios) returns jsonb
language sql stable set search_path = public, extensions as $$
  select jsonb_build_object('id', u.id, 'usuario', u.usuario, 'nombre', u.nombre,
    'rol', (select x.rol from public.usuarios x where x.id = u.id),  -- el de verdad, aunque esté en modo chofer
    'tambien_chofer', u.tambien_chofer,
    'debe_cambiar', u.debe_cambiar, 'camion_id', u.camion_id, 'principal', u.principal,
    'camion', (select c.nombre from public.camiones c where c.id = u.camion_id))
$$;

-- ===== Historial: se llena solo, con cada cambio que hace un administrador desde la app =====
-- Un valor como lo lee la gente (nombre en vez de número interno)
create or replace function public._legible(k text, v jsonb) returns text
language plpgsql stable set search_path = public as $$
declare t text := v #>> '{}';
begin
  if t is null or t = '' or t = '[]' then return null; end if;
  if k = 'camion_id' then return coalesce((select nombre from public.camiones where id = t::bigint), t);
  elsif k = 'chofer_id' then return coalesce((select nombre from public.usuarios where id = t::bigint), t);
  elsif k = 'cliente_id' then return coalesce((select nombre from public.clientes where id = t::bigint), t);
  elsif k = 'material_id' then return coalesce((select nombre from public.materiales where id = t::bigint), t);
  elsif k = 'entrega_id' then return coalesce((select nombre from public.entregas where id = t::bigint), t);
  elsif k = 'ruta_id' then return coalesce((select r.origen || ' → ' || c.nombre from public.rutas r join public.clientes c on c.id = r.cliente_id where r.id = t::bigint), t);
  elsif k = 'materiales' then return (select string_agg(m.nombre, ', ' order by m.nombre) from public.materiales m where m.id in (select x::bigint from jsonb_array_elements_text(v) x));
  elsif jsonb_typeof(v) = 'boolean' then return case when t = 'true' then 'Sí' else 'No' end;
  end if;
  return t;
end $$;

create or replace function public._anotar() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_quien bigint := nullif(current_setting('tsm.usuario', true), '')::bigint;
  v_accion text := coalesce(current_setting('tsm.accion', true), '');
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) else '{}'::jsonb end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) else '{}'::jsonb end;
  x jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  v_det jsonb := '[]';
  v_tit text;
  k text;
begin
  -- Sin administrador de por medio (chofer enviando, o trabajo directo en la base) no se anota
  if v_quien is null then return null; end if;
  foreach k in array array['nombre','usuario','rol','tambien_chofer','principal','camion_id','cedula','telefono','licencia_tipo','licencia_vence',
      'placa','marca','anio','odometro','aceite_cada_km','costo_km','rendimiento_ref','origen','cliente_id','chofer_id','ruta_id','material_id',
      'fecha','estado','km','tarifa','guia','folio','num_viaje','hora','toneladas','factura','litros','precio_litro','monto','estacion',
      'tipo','descripcion','costo','entrega_id','materiales','da_folio','notas','nota','activo'] loop
    continue when not (x ? k) or (o->k) is not distinct from (n->k);
    -- El odómetro del camión sube solo con el diésel y el taller: no es un cambio a mano
    continue when tg_table_name = 'camiones' and k = 'odometro' and v_accion <> 'camion_guardar';
    -- Al crear o borrar, solo lo que tiene dato
    continue when tg_op <> 'UPDATE' and (coalesce(x->>k, '') in ('', '0', '[]', 'false') or k = 'activo' or (tg_op = 'INSERT' and k = 'nombre'));
    v_det := v_det || jsonb_build_object('campo', k, 'antes', public._legible(k, o->k), 'ahora', public._legible(k, n->k));
  end loop;
  if tg_table_name = 'usuarios' and tg_op = 'UPDATE' and o->>'clave_hash' is distinct from n->>'clave_hash' then
    v_det := v_det || jsonb_build_object('campo', 'clave', 'antes', null, 'ahora', 'cambiada');
  end if;
  if tg_op = 'UPDATE' and v_det = '[]' then return null; end if;

  v_tit := case tg_table_name
    when 'viajes' then 'Viaje · ' || coalesce('boleta ' || nullif(x->>'guia', ''), to_char((x->>'fecha')::date, 'DD/MM/YYYY') || ' · ' || coalesce(public._legible('camion_id', x->'camion_id'), ''))
    when 'diesel' then 'Diésel · ' || coalesce(public._legible('camion_id', x->'camion_id'), '') || ' · ' || to_char((x->>'fecha')::date, 'DD/MM/YYYY')
    when 'mantenimientos' then 'Mantenimiento · ' || coalesce(public._legible('camion_id', x->'camion_id'), '') || ' · ' || to_char((x->>'fecha')::date, 'DD/MM/YYYY')
    when 'gastos' then 'Gasto · ' || coalesce(nullif(x->>'descripcion', ''), x->>'tipo') || ' · ' || to_char((x->>'fecha')::date, 'DD/MM/YYYY')
    when 'rutas' then 'Ruta · ' || (x->>'origen') || ' → ' || coalesce(public._legible('cliente_id', x->'cliente_id'), '')
    when 'usuarios' then case when x->>'rol' = 'admin' then case when (x->>'tambien_chofer')::boolean then 'Administrador y chofer · ' else 'Administrador · ' end else 'Chofer · ' end || (x->>'nombre')
    when 'camiones' then 'Camión · ' || (x->>'nombre')
    when 'clientes' then 'Cliente · ' || (x->>'nombre')
    when 'materiales' then 'Material · ' || (x->>'nombre')
    else 'Lugar de entrega · ' || (x->>'nombre') end;

  insert into public.cambios(usuario_id, quien, tabla, registro_id, accion, titulo, detalle)
  values (v_quien, coalesce((select nombre from public.usuarios where id = v_quien), '—'), tg_table_name, (x->>'id')::bigint,
          case tg_op when 'INSERT' then 'nuevo' when 'DELETE' then 'borrado' else 'cambio' end, v_tit, v_det);
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['camiones','usuarios','clientes','materiales','rutas','entregas','viajes','diesel','mantenimientos','gastos'] loop
    execute format('drop trigger if exists anotar on public.%I', t);
    execute format('create trigger anotar after insert or update or delete on public.%I for each row execute function public._anotar()', t);
  end loop;
end $$;

-- ===== Acciones nuevas del administrador (las llama api). Devuelve vacío si la acción no es de estas =====
create or replace function public._mantener(v_u public.usuarios, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  a text := p->>'action';
  v_cam bigint; v_nuevo bigint; v_antes bigint; v_n int := 0; v_total int := 0; v_q text;
  r record;
begin
  if a = 'camion_chofer' then
    -- Poner chofer a un camión. anteriores: 'cambio' (pasan al camión que deja el nuevo), 'sin' (quedan sin camión) o 'siguen'
    v_cam := public._n(p, 'camion_id')::bigint; v_nuevo := public._n(p, 'chofer_id')::bigint;
    if not exists (select 1 from public.camiones where id = v_cam and activo) then
      return jsonb_build_object('ok', false, 'error', 'Ese camión está inactivo o no existe.');
    end if;
    if coalesce(p->>'anteriores', '') not in ('cambio', 'sin', 'siguen') then
      return jsonb_build_object('ok', false, 'error', 'Escoja qué pasa con el chofer que estaba.');
    end if;
    if v_nuevo is null then
      update public.usuarios set camion_id = null where camion_id = v_cam;
      return jsonb_build_object('ok', true);
    end if;
    perform 1 from public.usuarios where id = v_nuevo or camion_id = v_cam order by id for update;
    select camion_id into v_antes from public.usuarios where id = v_nuevo and activo and (rol = 'chofer' or tambien_chofer);
    if not found then return jsonb_build_object('ok', false, 'error', 'Ese chofer está inactivo o no existe.'); end if;
    if p->>'anteriores' = 'cambio' and (v_antes is null or v_antes = v_cam) then
      return jsonb_build_object('ok', false, 'error', 'Ese chofer ya no tiene otro camión para cambiar. Vuelva a abrir la pantalla.');
    end if;
    if p->>'anteriores' <> 'siguen' then
      update public.usuarios set camion_id = case when p->>'anteriores' = 'cambio' then v_antes end where camion_id = v_cam and id <> v_nuevo;
    end if;
    update public.usuarios set camion_id = v_cam where id = v_nuevo and camion_id is distinct from v_cam;
    return jsonb_build_object('ok', true);

  elsif a = 'rutas_guardar' then
    -- Km y tarifas de varias rutas a la vez: o se guardan todas o ninguna
    if jsonb_typeof(p->'rutas') is distinct from 'array' then return jsonb_build_object('ok', false, 'error', 'No hay cambios.'); end if;
    for r in select x from jsonb_array_elements(p->'rutas') x loop
      if coalesce(public._n(r.x, 'km'), -1) < 0 or coalesce(public._n(r.x, 'tarifa'), -1) < 0 then
        raise exception 'Revise los km y las tarifas: no pueden ser negativos.';
      end if;
      update public.rutas set km = public._n(r.x, 'km'), tarifa = public._n(r.x, 'tarifa') where id = public._n(r.x, 'id')::bigint;
      get diagnostics v_n = row_count;
      if v_n = 0 then raise exception 'Una de las rutas ya no existe. Vuelva a abrir la pantalla.'; end if;
      v_total := v_total + v_n;
    end loop;
    return jsonb_build_object('ok', true, 'n', v_total);

  elsif a = 'historial' then
    if not v_u.principal then return jsonb_build_object('ok', false, 'error', 'El historial solo lo ve el administrador principal.'); end if;
    v_q := translate(lower(coalesce(public._t(p, 'q'), '')), 'áéíóúüñ', 'aeiouun');
    return jsonb_build_object('ok', true, 'cambios', coalesce((select jsonb_agg(to_jsonb(s) order by s.id desc) from (
      select c.id, c.momento, c.quien, c.accion, c.titulo, c.detalle from public.cambios c
      where (public._n(p, 'antes_de') is null or c.id < public._n(p, 'antes_de')::bigint)
        and (v_q = '' or position(v_q in translate(lower(c.titulo || ' ' || c.quien || ' ' || c.detalle::text), 'áéíóúüñ', 'aeiouun')) > 0)
      order by c.id desc limit 50) s), '[]'));
  end if;
  return null;
end $$;

create or replace function public.api(p_token text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_u public.usuarios;
  a text := coalesce(p->>'action', '');
  v_id bigint;
  v_foto bigint;
  v_foto2 bigint;
  v_res jsonb;
  v_hoy date := public._hoy();
  r record;
begin
  -- Sesión
  select u.* into v_u from public.sesiones s join public.usuarios u on u.id = s.usuario_id
    where s.token = p_token and u.activo and s.ultimo > now() - interval '12 hours';
  if v_u.id is null then
    return jsonb_build_object('ok', false, 'error', 'Su sesión terminó. Vuelva a entrar.', 'sesion', false);
  end if;
  update public.sesiones set ultimo = now() where token = p_token and ultimo < now() - interval '5 minutes';
  -- Un dueño en modo chofer se trata igual que un chofer: sin precios, y lo que envía queda por revisar
  if v_u.rol = 'admin' and v_u.tambien_chofer and p->>'modo' = 'chofer' then v_u.rol := 'chofer'; end if;
  -- Para el historial: quién hace el cambio y desde cuál acción
  perform set_config('tsm.usuario', case when v_u.rol = 'admin' then v_u.id::text else '' end, true), set_config('tsm.accion', a, true);

  -- ----- Para todos -----
  if a = 'yo' then
    return jsonb_build_object('ok', true, 'perfil', public._perfil(v_u), 'cierre_min', public._cierre_min());

  elsif a = 'salir' then
    delete from public.sesiones where token = p_token;
    return jsonb_build_object('ok', true);

  elsif a = 'cambiar_clave' then
    if v_u.clave_hash <> crypt(coalesce(p->>'actual', ''), v_u.clave_hash) then
      return jsonb_build_object('ok', false, 'error', 'La contraseña actual no es correcta.');
    end if;
    if length(coalesce(p->>'nueva', '')) < 4 then
      return jsonb_build_object('ok', false, 'error', 'La contraseña nueva debe tener al menos 4 caracteres.');
    end if;
    if p->>'nueva' = p->>'actual' or p->>'nueva' = '12345' then
      return jsonb_build_object('ok', false, 'error', 'Escoja una contraseña diferente.');
    end if;
    update public.usuarios set clave_hash = crypt(p->>'nueva', gen_salt('bf', 10)), debe_cambiar = false where id = v_u.id;
    delete from public.sesiones where usuario_id = v_u.id and token <> p_token;
    select * into v_u from public.usuarios where id = v_u.id;
    return jsonb_build_object('ok', true, 'perfil', public._perfil(v_u));
  end if;

  if v_u.debe_cambiar then
    return jsonb_build_object('ok', false, 'error', 'Primero cambie su contraseña.', 'cambiar', true);
  end if;

  if a = 'seguridad_guardar' then
    if v_u.rol <> 'admin' then return jsonb_build_object('ok', false, 'error', 'Solo el administrador puede hacer esto.'); end if;
    if coalesce(public._n(p, 'cierre_min'), 0) not in (5, 10, 15, 30) then
      return jsonb_build_object('ok', false, 'error', 'Escoja los minutos.');
    end if;
    update public.ajustes set cierre_min = public._n(p, 'cierre_min')::int where id = 1;
    return jsonb_build_object('ok', true, 'cierre_min', public._cierre_min());

  elsif a = 'catalogos' then
    -- Lo que necesita la app para escoger (sin precios para choferes)
    return jsonb_build_object('ok', true, 'perfil', public._perfil(v_u),
      'camiones', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'nombre', c.nombre, 'placa', c.placa) order by c.nombre)
          from public.camiones c where c.activo and (v_u.rol = 'admin' or v_u.camion_id is null or c.id = v_u.camion_id)), '[]'),
      'clientes', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'nombre', c.nombre, 'da_folio', c.da_folio, 'entrega_id', c.entrega_id, 'materiales', c.materiales) order by c.nombre)
          from public.clientes c where c.activo), '[]'),
      'materiales', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'nombre', m.nombre) order by m.nombre)
          from public.materiales m where m.activo), '[]'),
      'rutas', coalesce((select jsonb_agg(jsonb_build_object('id', ru.id, 'origen', ru.origen, 'cliente_id', ru.cliente_id,
              'cliente', cl.nombre, 'km', ru.km) || case when v_u.rol = 'admin' then jsonb_build_object('tarifa', ru.tarifa) else '{}'::jsonb end
              order by cl.nombre, ru.origen)
          from public.rutas ru join public.clientes cl on cl.id = ru.cliente_id where ru.activo and cl.activo), '[]'),
      'entregas', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'nombre', e.nombre) order by e.nombre)
          from public.entregas e where e.activo), '[]'),
      -- Clientes que más usa esta persona y la última ruta de cada uno (si aún no tiene viajes, los de todos)
      'usados', coalesce((select jsonb_agg(jsonb_build_object('cliente_id', s.cliente_id, 'ruta_id', s.ruta_id) order by s.n desc, s.cliente_id)
          from (select v.cliente_id, count(*) as n, (array_agg(v.ruta_id order by v.id desc) filter (where v.ruta_id is not null))[1] as ruta_id
                from public.viajes v
                where v.cliente_id is not null and v.fecha >= v_hoy - 120
                  and (v.chofer_id = v_u.id or not exists (select 1 from public.viajes x where x.chofer_id = v_u.id and x.fecha >= v_hoy - 120))
                group by v.cliente_id) s), '[]'),
      'estaciones', coalesce((select jsonb_agg(e order by e) from (select distinct d.estacion as e from public.diesel d where d.estacion is not null) s), '[]'),
      'choferes', case when v_u.rol = 'admin' then coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'nombre', u.nombre) order by u.nombre)
          from public.usuarios u where u.activo and (u.rol = 'chofer' or u.tambien_chofer)), '[]') else '[]'::jsonb end);

  elsif a = 'foto' then
    v_id := public._n(p, 'id')::bigint;
    select f.datos into v_res from (select to_jsonb(datos) as datos from public.fotos
      where id = v_id and (v_u.rol = 'admin' or subida_por = v_u.id)) f;
    if v_res is null then return jsonb_build_object('ok', false, 'error', 'Foto no encontrada.'); end if;
    return jsonb_build_object('ok', true, 'datos', v_res);

  elsif a = 'viaje_nuevo' or a = 'viaje_reenviar' then
    declare v_ruta public.rutas; v_cam bigint := public._n(p, 'camion_id')::bigint;
    begin
      if v_u.rol = 'chofer' and v_u.camion_id is not null then v_cam := v_u.camion_id; end if;
      if v_cam is null or not exists (select 1 from public.camiones where id = v_cam and activo) then
        return jsonb_build_object('ok', false, 'error', 'Escoja el camión.');
      end if;
      select * into v_ruta from public.rutas where id = public._n(p, 'ruta_id')::bigint and activo;
      if v_ruta.id is null then return jsonb_build_object('ok', false, 'error', 'Escoja el cliente y la ruta.'); end if;
      if public._n(p, 'material_id') is null then return jsonb_build_object('ok', false, 'error', 'Escoja el material.'); end if;
      if a = 'viaje_reenviar' then
        select id, foto_id, foto2_id into v_id, v_foto, v_foto2 from public.viajes
          where id = public._n(p, 'id')::bigint and chofer_id = v_u.id and estado = 'devuelto';
        if v_id is null then return jsonb_build_object('ok', false, 'error', 'Ese viaje ya no se puede corregir.'); end if;
      end if;
      if public._t(p, 'foto') is not null then
        if length(p->>'foto') > 3000000 then return jsonb_build_object('ok', false, 'error', 'La foto es muy pesada.'); end if;
        insert into public.fotos(datos, subida_por) values (p->>'foto', v_u.id) returning id into v_foto;
      end if;
      if public._t(p, 'foto2') is not null then
        if length(p->>'foto2') > 3000000 then return jsonb_build_object('ok', false, 'error', 'La foto es muy pesada.'); end if;
        insert into public.fotos(datos, subida_por) values (p->>'foto2', v_u.id) returning id into v_foto2;
      elsif public._t(p, 'foto') is not null then
        v_foto2 := null;  -- mandó una sola foto nueva
      end if;
      -- Sin foto solo si el chofer escogió «Llenar a mano» (queda marcado para el administrador)
      if v_foto is null and not public._b(p, 'sin_foto', false) then
        return jsonb_build_object('ok', false, 'error', 'Falta la foto de la boleta.');
      end if;
      if public._n(p, 'toneladas') is not null and (public._n(p, 'toneladas') <= 0 or public._n(p, 'toneladas') > 100) then
        return jsonb_build_object('ok', false, 'error', 'Revise el peso: no puede pasar de 100 toneladas.');
      end if;
      if a = 'viaje_nuevo' then
        insert into public.viajes(fecha, camion_id, chofer_id, cliente_id, material_id, ruta_id, km, guia, tarifa, costo_estimado, foto_id,
                                  foto2_id, folio, num_viaje, hora, toneladas, placa_ticket, fecha_ticket, leidos, entrega_id)
        values (v_hoy, v_cam, v_u.id, v_ruta.cliente_id, public._n(p, 'material_id')::bigint, v_ruta.id, v_ruta.km,
                public._t(p, 'guia'), v_ruta.tarifa, round(v_ruta.km * public._costo_km(v_cam)), v_foto,
                v_foto2, public._t(p, 'folio'), public._t(p, 'num_viaje'), public._t(p, 'hora'), public._n(p, 'toneladas'),
                public._t(p, 'placa_ticket'), public._d(p, 'fecha_ticket'), public._t(p, 'leidos'), public._n(p, 'entrega_id')::bigint)
        returning id into v_id;
      else
        update public.viajes set camion_id = v_cam, cliente_id = v_ruta.cliente_id, material_id = public._n(p, 'material_id')::bigint,
          ruta_id = v_ruta.id, km = v_ruta.km, guia = public._t(p, 'guia'), tarifa = v_ruta.tarifa,
          costo_estimado = round(v_ruta.km * public._costo_km(v_cam)), foto_id = v_foto, foto2_id = v_foto2, estado = 'por_revisar',
          folio = case when p ? 'folio' then public._t(p, 'folio') else folio end,
          num_viaje = case when p ? 'num_viaje' then public._t(p, 'num_viaje') else num_viaje end,
          hora = case when p ? 'hora' then public._t(p, 'hora') else hora end,
          toneladas = case when p ? 'toneladas' then public._n(p, 'toneladas') else toneladas end,
          placa_ticket = case when p ? 'placa_ticket' then public._t(p, 'placa_ticket') else placa_ticket end,
          fecha_ticket = case when p ? 'fecha_ticket' then public._d(p, 'fecha_ticket') else fecha_ticket end,
          leidos = case when p ? 'leidos' then public._t(p, 'leidos') else leidos end,
          entrega_id = case when p ? 'entrega_id' then public._n(p, 'entrega_id')::bigint else entrega_id end
        where id = v_id;
      end if;
      return jsonb_build_object('ok', true, 'id', v_id);
    end;

  elsif a = 'diesel_nuevo' then
    declare v_cam bigint := public._n(p, 'camion_id')::bigint;
    begin
      if v_u.rol = 'chofer' and v_u.camion_id is not null then v_cam := v_u.camion_id; end if;
      if v_cam is null or not exists (select 1 from public.camiones where id = v_cam and activo) then
        return jsonb_build_object('ok', false, 'error', 'Escoja el camión.');
      end if;
      if coalesce(public._n(p, 'litros'), 0) <= 0 then return jsonb_build_object('ok', false, 'error', 'Escriba los litros.'); end if;
      if coalesce(public._n(p, 'monto'), 0) <= 0 then return jsonb_build_object('ok', false, 'error', 'Escriba el monto pagado.'); end if;
      if public._t(p, 'foto') is not null then
        if length(p->>'foto') > 3000000 then return jsonb_build_object('ok', false, 'error', 'La foto es muy pesada.'); end if;
        insert into public.fotos(datos, subida_por) values (p->>'foto', v_u.id) returning id into v_foto;
      end if;
      if public._t(p, 'foto2') is not null then
        if length(p->>'foto2') > 3000000 then return jsonb_build_object('ok', false, 'error', 'La foto es muy pesada.'); end if;
        insert into public.fotos(datos, subida_por) values (p->>'foto2', v_u.id) returning id into v_foto2;
      end if;
      insert into public.diesel(fecha, camion_id, chofer_id, litros, monto, odometro, foto_id, estado, foto2_id, precio_litro, estacion)
      values (case when v_u.rol = 'admin' then coalesce(public._d(p, 'fecha'), v_hoy) else v_hoy end,
              v_cam, case when v_u.rol = 'admin' then public._n(p, 'chofer_id')::bigint else v_u.id end,
              public._n(p, 'litros'), public._n(p, 'monto'), public._n(p, 'odometro')::int, v_foto,
              case when v_u.rol = 'admin' then 'aprobado' else 'por_revisar' end,
              v_foto2, public._n(p, 'precio_litro'), public._t(p, 'estacion'))
      returning id into v_id;
      if v_u.rol = 'admin' and public._n(p, 'odometro') is not null then
        update public.camiones set odometro = greatest(odometro, public._n(p, 'odometro')::int) where id = v_cam;
      end if;
      return jsonb_build_object('ok', true, 'id', v_id);
    end;

  elsif a = 'mis_viajes' then
    return jsonb_build_object('ok', true,
      'viajes', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'fecha', v.fecha, 'camion', c.nombre, 'cliente', cl.nombre,
            'material', m.nombre, 'origen', ru.origen, 'km', v.km, 'guia', v.guia, 'estado', v.estado, 'nota', v.nota,
            'foto_id', v.foto_id, 'foto2_id', v.foto2_id, 'folio', v.folio, 'num_viaje', v.num_viaje, 'hora', v.hora,
            'toneladas', v.toneladas, 'placa_ticket', v.placa_ticket, 'fecha_ticket', v.fecha_ticket, 'leidos', v.leidos, 'entrega_id', v.entrega_id, 'ruta_id', v.ruta_id, 'material_id', v.material_id, 'camion_id', v.camion_id) order by v.fecha desc, v.id desc)
          from public.viajes v join public.camiones c on c.id = v.camion_id left join public.clientes cl on cl.id = v.cliente_id
          left join public.materiales m on m.id = v.material_id left join public.rutas ru on ru.id = v.ruta_id
          where v.chofer_id = v_u.id and v.fecha >= v_hoy - 60), '[]'),
      'diesel', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'fecha', d.fecha, 'camion', c.nombre, 'litros', d.litros,
            'odometro', d.odometro, 'estado', d.estado, 'nota', d.nota) order by d.fecha desc, d.id desc)
          from public.diesel d join public.camiones c on c.id = d.camion_id
          where d.chofer_id = v_u.id and d.fecha >= v_hoy - 60), '[]'));

  elsif a = 'mi_camion' then
    v_id := coalesce(case when v_u.rol = 'admin' then public._n(p, 'id')::bigint end, v_u.camion_id);
    if v_id is null then return jsonb_build_object('ok', true, 'camion', null); end if;
    return jsonb_build_object('ok', true, 'camion', (
      select jsonb_build_object('id', c.id, 'nombre', c.nombre, 'placa', c.placa, 'marca', c.marca, 'anio', c.anio,
        'odometro', c.odometro, 'aceite_cada_km', c.aceite_cada_km,
        'ultimo_aceite', (select jsonb_build_object('fecha', m.fecha, 'odometro', m.odometro) from public.mantenimientos m
                          where m.camion_id = c.id and m.tipo = 'aceite' order by m.fecha desc, m.id desc limit 1),
        'ultimas_llantas', (select jsonb_build_object('fecha', m.fecha, 'descripcion', m.descripcion) from public.mantenimientos m
                          where m.camion_id = c.id and m.tipo = 'llantas' order by m.fecha desc, m.id desc limit 1),
        'viajes_mes', (select count(*) from public.viajes v where v.camion_id = c.id and v.estado <> 'devuelto'
                          and v.fecha >= date_trunc('month', v_hoy)::date),
        'km_mes', (select coalesce(sum(v.km), 0) from public.viajes v where v.camion_id = c.id and v.estado <> 'devuelto'
                          and v.fecha >= date_trunc('month', v_hoy)::date))
      from public.camiones c where c.id = v_id));
  end if;

  -- ----- Solo administradores -----
  if v_u.rol <> 'admin' then
    return jsonb_build_object('ok', false, 'error', 'No tiene permiso para esto.');
  end if;

  -- Cambio de chofer, km y tarifas en lista, historial
  v_res := public._mantener(v_u, p);
  if v_res is not null then return v_res; end if;

  if a = 'admin_datos' then
    return jsonb_build_object('ok', true,
      'camiones', coalesce((select jsonb_agg(to_jsonb(c) order by c.activo desc, c.nombre) from public.camiones c), '[]'),
      'clientes', coalesce((select jsonb_agg(to_jsonb(c) order by c.activo desc, c.nombre) from public.clientes c), '[]'),
      'materiales', coalesce((select jsonb_agg(to_jsonb(m) order by m.activo desc, m.nombre) from public.materiales m), '[]'),
      'rutas', coalesce((select jsonb_agg(to_jsonb(ru) || jsonb_build_object('cliente', cl.nombre) order by ru.activo desc, cl.nombre, ru.origen)
          from public.rutas ru join public.clientes cl on cl.id = ru.cliente_id), '[]'),
      'entregas', coalesce((select jsonb_agg(to_jsonb(e) order by e.activo desc, e.nombre) from public.entregas e), '[]'),
      'usuarios', coalesce((select jsonb_agg((to_jsonb(u) - 'clave_hash') || jsonb_build_object('camion', c.nombre) order by u.activo desc, u.rol, u.nombre)
          from public.usuarios u left join public.camiones c on c.id = u.camion_id), '[]'),
      'pendientes', (select count(*) from public.viajes where estado = 'por_revisar')
                  + (select count(*) from public.diesel where estado = 'por_revisar'));

  elsif a = 'pendientes' then
    return jsonb_build_object('ok', true, 'n', (select count(*) from public.viajes where estado = 'por_revisar')
                                             + (select count(*) from public.diesel where estado = 'por_revisar'));

  elsif a = 'usuario_guardar' then
    declare v_usr text := lower(trim(coalesce(p->>'usuario', ''))); v_rol text := coalesce(p->>'rol', 'chofer');
            v_activo boolean := public._b(p, 'activo', true);
    begin
      v_id := public._n(p, 'id')::bigint;
      if v_usr !~ '^[a-z0-9._-]{3,30}$' then
        return jsonb_build_object('ok', false, 'error', 'El usuario debe tener de 3 a 30 letras o números, sin espacios ni tildes.');
      end if;
      if public._t(p, 'nombre') is null then return jsonb_build_object('ok', false, 'error', 'Escriba el nombre.'); end if;
      if v_rol not in ('admin', 'chofer') then return jsonb_build_object('ok', false, 'error', 'Rol no válido.'); end if;
      if exists (select 1 from public.usuarios where usuario = v_usr and id is distinct from v_id) then
        return jsonb_build_object('ok', false, 'error', 'Ese usuario ya existe. Escoja otro.');
      end if;
      if v_id = v_u.id and (v_rol <> 'admin' or not v_activo) then
        return jsonb_build_object('ok', false, 'error', 'No puede quitarse a sí mismo el rol de administrador ni desactivarse.');
      end if;
      if not v_u.principal and (v_rol <> 'admin' or not v_activo) and exists (select 1 from public.usuarios where id = v_id and principal) then
        return jsonb_build_object('ok', false, 'error', 'Solo el administrador principal puede quitarse ese rol.');
      end if;
      if v_id is null then
        if length(coalesce(p->>'clave', '')) < 4 then
          return jsonb_build_object('ok', false, 'error', 'La contraseña inicial debe tener al menos 4 caracteres.');
        end if;
        insert into public.usuarios(usuario, nombre, rol, clave_hash, debe_cambiar, activo, cedula, telefono, licencia_vence, camion_id, licencia_tipo, tambien_chofer)
        values (v_usr, public._t(p, 'nombre'), v_rol, crypt(p->>'clave', gen_salt('bf', 10)), true, v_activo,
                public._t(p, 'cedula'), public._t(p, 'telefono'), public._d(p, 'licencia_vence'), public._n(p, 'camion_id')::bigint, public._t(p, 'licencia_tipo'), v_rol = 'admin' and public._b(p, 'tambien_chofer', false))
        returning id into v_id;
      else
        update public.usuarios set usuario = v_usr, nombre = public._t(p, 'nombre'), rol = v_rol, activo = v_activo,
          cedula = public._t(p, 'cedula'), telefono = public._t(p, 'telefono'), licencia_vence = public._d(p, 'licencia_vence'),
          camion_id = public._n(p, 'camion_id')::bigint,
          licencia_tipo = case when p ? 'licencia_tipo' then public._t(p, 'licencia_tipo') else licencia_tipo end,
          tambien_chofer = v_rol = 'admin' and public._b(p, 'tambien_chofer', tambien_chofer)
        where id = v_id;
        if length(coalesce(p->>'clave', '')) > 0 then
          if length(p->>'clave') < 4 then
            return jsonb_build_object('ok', false, 'error', 'La contraseña debe tener al menos 4 caracteres.');
          end if;
          update public.usuarios set clave_hash = crypt(p->>'clave', gen_salt('bf', 10)), debe_cambiar = true where id = v_id;
          delete from public.sesiones where usuario_id = v_id;
        end if;
        if not v_activo then delete from public.sesiones where usuario_id = v_id; end if;
      end if;
      -- Quién puede ver el historial: solo lo decide un administrador principal (y no se lo quita a sí mismo)
      if v_u.principal and p ? 'principal' and v_id <> v_u.id then
        update public.usuarios set principal = v_rol = 'admin' and public._b(p, 'principal', false)
          where id = v_id and principal is distinct from (v_rol = 'admin' and public._b(p, 'principal', false));
      end if;
      return jsonb_build_object('ok', true, 'id', v_id);
    end;

  elsif a = 'camion_guardar' then
    v_id := public._n(p, 'id')::bigint;
    if public._t(p, 'nombre') is null then return jsonb_build_object('ok', false, 'error', 'Escriba el nombre del camión.'); end if;
    if v_id is null then
      insert into public.camiones(nombre, placa, marca, anio, odometro, aceite_cada_km, costo_km, rendimiento_ref, notas, activo)
      values (public._t(p, 'nombre'), upper(public._t(p, 'placa')), public._t(p, 'marca'), public._n(p, 'anio')::int,
              coalesce(public._n(p, 'odometro')::int, 0), coalesce(public._n(p, 'aceite_cada_km')::int, 10000),
              coalesce(public._n(p, 'costo_km'), 0), coalesce(public._n(p, 'rendimiento_ref'), 0), public._t(p, 'notas'),
              public._b(p, 'activo', true))
      returning id into v_id;
    else
      update public.camiones set nombre = public._t(p, 'nombre'), placa = upper(public._t(p, 'placa')), marca = public._t(p, 'marca'),
        anio = public._n(p, 'anio')::int, odometro = coalesce(public._n(p, 'odometro')::int, odometro),
        aceite_cada_km = coalesce(public._n(p, 'aceite_cada_km')::int, 10000), costo_km = coalesce(public._n(p, 'costo_km'), 0),
        rendimiento_ref = coalesce(public._n(p, 'rendimiento_ref'), 0), notas = public._t(p, 'notas'), activo = public._b(p, 'activo', true)
      where id = v_id;
      -- Un camión desactivado no puede tener chofer: si no, ese chofer no podría enviar viajes
      if not public._b(p, 'activo', true) then update public.usuarios set camion_id = null where camion_id = v_id; end if;
    end if;
    return jsonb_build_object('ok', true, 'id', v_id);

  elsif a = 'cliente_guardar' then
    v_id := public._n(p, 'id')::bigint;
    if public._t(p, 'nombre') is null then return jsonb_build_object('ok', false, 'error', 'Escriba el nombre del cliente.'); end if;
    if exists (select 1 from public.clientes where lower(nombre) = lower(public._t(p, 'nombre')) and id is distinct from v_id) then
      return jsonb_build_object('ok', false, 'error', 'Ese cliente ya existe.');
    end if;
    if v_id is null then
      insert into public.clientes(nombre, telefono, notas, activo, da_folio, entrega_id, materiales)
      values (public._t(p, 'nombre'), public._t(p, 'telefono'), public._t(p, 'notas'), public._b(p, 'activo', true),
              public._b(p, 'da_folio', false), public._n(p, 'entrega_id')::bigint, coalesce(public._lista(p, 'materiales')::bigint[], '{}')) returning id into v_id;
    else
      update public.clientes set nombre = public._t(p, 'nombre'), telefono = public._t(p, 'telefono'), notas = public._t(p, 'notas'),
        activo = public._b(p, 'activo', true), da_folio = public._b(p, 'da_folio', da_folio),
        materiales = case when p ? 'materiales' then coalesce(public._lista(p, 'materiales')::bigint[], '{}') else materiales end,
        entrega_id = case when p ? 'entrega_id' then public._n(p, 'entrega_id')::bigint else entrega_id end where id = v_id;
    end if;
    return jsonb_build_object('ok', true, 'id', v_id);

  elsif a = 'material_guardar' then
    v_id := public._n(p, 'id')::bigint;
    if public._t(p, 'nombre') is null then return jsonb_build_object('ok', false, 'error', 'Escriba el material.'); end if;
    if exists (select 1 from public.materiales where lower(nombre) = lower(public._t(p, 'nombre')) and id is distinct from v_id) then
      return jsonb_build_object('ok', false, 'error', 'Ese material ya existe.');
    end if;
    if v_id is null then
      insert into public.materiales(nombre, activo) values (public._t(p, 'nombre'), public._b(p, 'activo', true)) returning id into v_id;
    else
      update public.materiales set nombre = public._t(p, 'nombre'), activo = public._b(p, 'activo', true) where id = v_id;
    end if;
    return jsonb_build_object('ok', true, 'id', v_id);

  elsif a = 'entrega_guardar' then
    v_id := public._n(p, 'id')::bigint;
    if public._t(p, 'nombre') is null then return jsonb_build_object('ok', false, 'error', 'Escriba el lugar de entrega.'); end if;
    if exists (select 1 from public.entregas where lower(nombre) = lower(public._t(p, 'nombre')) and id is distinct from v_id) then
      return jsonb_build_object('ok', false, 'error', 'Ese lugar ya existe.');
    end if;
    if v_id is null then
      insert into public.entregas(nombre, activo) values (public._t(p, 'nombre'), public._b(p, 'activo', true)) returning id into v_id;
    else
      update public.entregas set nombre = public._t(p, 'nombre'), activo = public._b(p, 'activo', true) where id = v_id;
    end if;
    return jsonb_build_object('ok', true, 'id', v_id);

  elsif a = 'ruta_guardar' then
    v_id := public._n(p, 'id')::bigint;
    if public._t(p, 'origen') is null then return jsonb_build_object('ok', false, 'error', 'Escriba el lugar de salida.'); end if;
    if not exists (select 1 from public.clientes where id = public._n(p, 'cliente_id')::bigint) then
      return jsonb_build_object('ok', false, 'error', 'Escoja el cliente.');
    end if;
    if v_id is null then
      insert into public.rutas(origen, cliente_id, km, tarifa, activo)
      values (public._t(p, 'origen'), public._n(p, 'cliente_id')::bigint, coalesce(public._n(p, 'km'), 0),
              coalesce(public._n(p, 'tarifa'), 0), public._b(p, 'activo', true)) returning id into v_id;
    else
      update public.rutas set origen = public._t(p, 'origen'), cliente_id = public._n(p, 'cliente_id')::bigint,
        km = coalesce(public._n(p, 'km'), 0), tarifa = coalesce(public._n(p, 'tarifa'), 0), activo = public._b(p, 'activo', true)
      where id = v_id;
    end if;
    return jsonb_build_object('ok', true, 'id', v_id);

  elsif a = 'revisar_lista' then
    return jsonb_build_object('ok', true,
      'viajes', coalesce((select jsonb_agg(to_jsonb(v) || jsonb_build_object('camion', c.nombre, 'chofer', u.nombre, 'cliente', cl.nombre,
              'material', m.nombre, 'origen', ru.origen) order by v.creado)
          from public.viajes v join public.camiones c on c.id = v.camion_id left join public.usuarios u on u.id = v.chofer_id
          left join public.clientes cl on cl.id = v.cliente_id left join public.materiales m on m.id = v.material_id
          left join public.rutas ru on ru.id = v.ruta_id where v.estado = 'por_revisar'), '[]'),
      'diesel', coalesce((select jsonb_agg(to_jsonb(d) || jsonb_build_object('camion', c.nombre, 'chofer', u.nombre, 'odometro_camion', c.odometro) order by d.creado)
          from public.diesel d join public.camiones c on c.id = d.camion_id left join public.usuarios u on u.id = d.chofer_id
          where d.estado = 'por_revisar'), '[]'));

  elsif a = 'viajes_lista' then
    return jsonb_build_object('ok', true, 'viajes', coalesce((select jsonb_agg(to_jsonb(v) || jsonb_build_object('camion', c.nombre, 'chofer', u.nombre,
            'cliente', cl.nombre, 'material', m.nombre, 'origen', ru.origen, 'entrega', e.nombre) order by v.fecha desc, v.id desc)
        from public.viajes v join public.camiones c on c.id = v.camion_id left join public.usuarios u on u.id = v.chofer_id
        left join public.clientes cl on cl.id = v.cliente_id left join public.materiales m on m.id = v.material_id
        left join public.rutas ru on ru.id = v.ruta_id left join public.entregas e on e.id = v.entrega_id
        where (public._b(p, 'todas', false)
               or v.fecha between coalesce(public._d(p, 'desde'), date_trunc('month', v_hoy)::date) and coalesce(public._d(p, 'hasta'), v_hoy))
          -- Buscador: varias opciones de un mismo tipo suman; tipos distintos se combinan
          and (public._lista(p, 'camiones') is null or v.camion_id::text = any(public._lista(p, 'camiones')))
          and (public._lista(p, 'choferes') is null or v.chofer_id::text = any(public._lista(p, 'choferes')))
          and (public._lista(p, 'clientes') is null or v.cliente_id::text = any(public._lista(p, 'clientes')))
          and (public._lista(p, 'materiales') is null or v.material_id::text = any(public._lista(p, 'materiales')))
          and (public._lista(p, 'rutas') is null or v.ruta_id::text = any(public._lista(p, 'rutas')))
          and (public._lista(p, 'estados') is null or v.estado = any(public._lista(p, 'estados'))
               or ('por_cobrar' = any(public._lista(p, 'estados')) and v.estado in ('aprobado','facturado')))
          and (public._lista(p, 'boletas') is null or v.guia = any(public._lista(p, 'boletas')))
          and (public._lista(p, 'folios') is null or v.folio = any(public._lista(p, 'folios')))
          and (public._lista(p, 'nums_viaje') is null or v.num_viaje = any(public._lista(p, 'nums_viaje')))
          and (public._lista(p, 'facturas') is null or v.factura = any(public._lista(p, 'facturas')))
          and (public._n(p, 'camion_id') is null or v.camion_id = public._n(p, 'camion_id')::bigint)
          and (public._n(p, 'chofer_id') is null or v.chofer_id = public._n(p, 'chofer_id')::bigint)
          and (public._n(p, 'cliente_id') is null or v.cliente_id = public._n(p, 'cliente_id')::bigint)
          and (public._n(p, 'material_id') is null or v.material_id = public._n(p, 'material_id')::bigint)
          and (public._n(p, 'ruta_id') is null or v.ruta_id = public._n(p, 'ruta_id')::bigint)
          and (public._t(p, 'estado') is null or v.estado = p->>'estado'
               or (p->>'estado' = 'por_cobrar' and v.estado in ('aprobado','facturado')))), '[]'));

  elsif a = 'viajes_buscar' then
    -- Sugerencias por número (boleta, folio, No. de viaje o factura) en todas las fechas
    declare v_q text := lower(coalesce(public._t(p, 'q'), ''));
    begin
      if length(v_q) < 2 then return jsonb_build_object('ok', true, 'hallados', '[]'::jsonb); end if;
      return jsonb_build_object('ok', true, 'hallados', coalesce((select jsonb_agg(to_jsonb(s)) from (
        select n.tipo, n.valor, count(*) as viajes, max(v.fecha) as fecha,
               (array_agg(cl.nombre order by v.fecha desc, v.id desc))[1] as cliente, (array_agg(c.nombre order by v.fecha desc, v.id desc))[1] as camion
        from public.viajes v join public.camiones c on c.id = v.camion_id left join public.clientes cl on cl.id = v.cliente_id
        cross join lateral (values ('boletas', v.guia), ('folios', v.folio), ('nums_viaje', v.num_viaje), ('facturas', v.factura)) n(tipo, valor)
        where position(v_q in lower(n.valor)) > 0
        group by n.tipo, n.valor
        order by lower(n.valor) = v_q desc, position(v_q in lower(n.valor)), max(v.fecha) desc, n.valor limit 12) s), '[]'));
    end;

  elsif a = 'viaje_guardar' then
    -- Crear (directo aprobado) o corregir un viaje; también cambia el estado
    declare v_ruta public.rutas; v_estado text := coalesce(public._t(p, 'estado'), 'aprobado');
    begin
      v_id := public._n(p, 'id')::bigint;
      if v_estado not in ('por_revisar','devuelto','aprobado','facturado','pagado') then
        return jsonb_build_object('ok', false, 'error', 'Estado no válido.');
      end if;
      if not exists (select 1 from public.camiones where id = public._n(p, 'camion_id')::bigint) then
        return jsonb_build_object('ok', false, 'error', 'Escoja el camión.');
      end if;
      select * into v_ruta from public.rutas where id = public._n(p, 'ruta_id')::bigint;
      if public._t(p, 'foto') is not null then
        insert into public.fotos(datos, subida_por) values (p->>'foto', v_u.id) returning id into v_foto;
      end if;
      if v_id is null then
        insert into public.viajes(fecha, camion_id, chofer_id, cliente_id, material_id, ruta_id, km, guia, toneladas, tarifa,
                                  costo_estimado, estado, nota, foto_id, factura, revisado_por, revisado, folio, num_viaje, hora, entrega_id)
        values (coalesce(public._d(p, 'fecha'), v_hoy), public._n(p, 'camion_id')::bigint, public._n(p, 'chofer_id')::bigint,
                coalesce(v_ruta.cliente_id, public._n(p, 'cliente_id')::bigint), public._n(p, 'material_id')::bigint, v_ruta.id,
                coalesce(public._n(p, 'km'), v_ruta.km, 0), public._t(p, 'guia'), public._n(p, 'toneladas'),
                coalesce(public._n(p, 'tarifa'), v_ruta.tarifa, 0),
                round(coalesce(public._n(p, 'km'), v_ruta.km, 0) * public._costo_km(public._n(p, 'camion_id')::bigint)),
                v_estado, public._t(p, 'nota'), v_foto, public._t(p, 'factura'), v_u.id, now(),
                public._t(p, 'folio'), public._t(p, 'num_viaje'), public._t(p, 'hora'), public._n(p, 'entrega_id')::bigint)
        returning id into v_id;
      else
        update public.viajes set fecha = coalesce(public._d(p, 'fecha'), fecha), camion_id = public._n(p, 'camion_id')::bigint,
          chofer_id = public._n(p, 'chofer_id')::bigint, cliente_id = coalesce(v_ruta.cliente_id, public._n(p, 'cliente_id')::bigint),
          material_id = public._n(p, 'material_id')::bigint, ruta_id = v_ruta.id, km = coalesce(public._n(p, 'km'), v_ruta.km, 0),
          guia = public._t(p, 'guia'), toneladas = public._n(p, 'toneladas'), tarifa = coalesce(public._n(p, 'tarifa'), v_ruta.tarifa, 0),
          costo_estimado = round(coalesce(public._n(p, 'km'), v_ruta.km, 0) * public._costo_km(public._n(p, 'camion_id')::bigint)),
          estado = v_estado, nota = public._t(p, 'nota'), foto_id = coalesce(v_foto, foto_id), factura = public._t(p, 'factura'),
          fecha_factura = case when v_estado in ('facturado','pagado') then coalesce(fecha_factura, v_hoy) else fecha_factura end,
          fecha_pago = case when v_estado = 'pagado' then coalesce(fecha_pago, v_hoy) else null end,
          folio = case when p ? 'folio' then public._t(p, 'folio') else folio end,
          num_viaje = case when p ? 'num_viaje' then public._t(p, 'num_viaje') else num_viaje end,
          hora = case when p ? 'hora' then public._t(p, 'hora') else hora end,
          entrega_id = case when p ? 'entrega_id' then public._n(p, 'entrega_id')::bigint else entrega_id end,
          revisado_por = v_u.id, revisado = now()
        where id = v_id;
        if not found then return jsonb_build_object('ok', false, 'error', 'Viaje no encontrado.'); end if;
      end if;
      return jsonb_build_object('ok', true, 'id', v_id);
    end;

  elsif a = 'viajes_estado' then
    -- Cambiar varios viajes a facturado o pagado (cobros)
    if p->>'estado' not in ('aprobado','facturado','pagado') then
      return jsonb_build_object('ok', false, 'error', 'Estado no válido.');
    end if;
    update public.viajes set estado = p->>'estado',
      factura = coalesce(public._t(p, 'factura'), factura),
      fecha_factura = case when p->>'estado' in ('facturado','pagado') then coalesce(fecha_factura, v_hoy) else null end,
      fecha_pago = case when p->>'estado' = 'pagado' then v_hoy else null end
    where id in (select (jsonb_array_elements_text(p->'ids'))::bigint) and estado in ('aprobado','facturado','pagado');
    get diagnostics v_id = row_count;
    return jsonb_build_object('ok', true, 'n', v_id);

  elsif a = 'viaje_borrar' then
    delete from public.viajes where id = public._n(p, 'id')::bigint returning foto_id, foto2_id into v_foto, v_foto2;
    delete from public.fotos where id in (v_foto, v_foto2);
    return jsonb_build_object('ok', true);

  elsif a = 'diesel_lista' then
    return jsonb_build_object('ok', true, 'diesel', coalesce((select jsonb_agg(to_jsonb(d) || jsonb_build_object('camion', c.nombre, 'chofer', u.nombre)
            order by d.fecha desc, d.id desc)
        from public.diesel d join public.camiones c on c.id = d.camion_id left join public.usuarios u on u.id = d.chofer_id
        where d.fecha between coalesce(public._d(p, 'desde'), date_trunc('month', v_hoy)::date) and coalesce(public._d(p, 'hasta'), v_hoy)
          and (public._n(p, 'camion_id') is null or d.camion_id = public._n(p, 'camion_id')::bigint)), '[]'));

  elsif a = 'diesel_guardar' then
    v_id := public._n(p, 'id')::bigint;
    if coalesce(public._t(p, 'estado'), 'aprobado') not in ('por_revisar','devuelto','aprobado') then
      return jsonb_build_object('ok', false, 'error', 'Estado no válido.');
    end if;
    update public.diesel set fecha = coalesce(public._d(p, 'fecha'), fecha), camion_id = coalesce(public._n(p, 'camion_id')::bigint, camion_id),
      litros = coalesce(public._n(p, 'litros'), litros), monto = coalesce(public._n(p, 'monto'), monto),
      chofer_id = case when p ? 'chofer_id' then public._n(p, 'chofer_id')::bigint else chofer_id end,
      odometro = public._n(p, 'odometro')::int,
      precio_litro = case when p ? 'precio_litro' then public._n(p, 'precio_litro') else precio_litro end,
      estacion = case when p ? 'estacion' then public._t(p, 'estacion') else estacion end,
      estado = coalesce(public._t(p, 'estado'), 'aprobado'), nota = public._t(p, 'nota')
    where id = v_id returning camion_id into v_foto;
    if not found then return jsonb_build_object('ok', false, 'error', 'Registro no encontrado.'); end if;
    if public._n(p, 'odometro') is not null and coalesce(public._t(p, 'estado'), 'aprobado') = 'aprobado' then
      update public.camiones set odometro = greatest(odometro, public._n(p, 'odometro')::int) where id = v_foto;
    end if;
    return jsonb_build_object('ok', true, 'id', v_id);

  elsif a = 'diesel_borrar' then
    delete from public.diesel where id = public._n(p, 'id')::bigint returning foto_id, foto2_id into v_foto, v_foto2;
    delete from public.fotos where id in (v_foto, v_foto2);
    return jsonb_build_object('ok', true);

  elsif a = 'mant_lista' then
    return jsonb_build_object('ok', true,
      'mantenimientos', coalesce((select jsonb_agg(to_jsonb(m) || jsonb_build_object('camion', c.nombre) order by m.fecha desc, m.id desc)
        from public.mantenimientos m join public.camiones c on c.id = m.camion_id
        where (public._n(p, 'camion_id') is null or m.camion_id = public._n(p, 'camion_id')::bigint)
          and m.fecha >= coalesce(public._d(p, 'desde'), v_hoy - 365)), '[]'),
      'estado', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'nombre', c.nombre, 'odometro', c.odometro,
            'aceite_cada_km', c.aceite_cada_km,
            'ultimo_aceite', (select jsonb_build_object('fecha', m.fecha, 'odometro', m.odometro) from public.mantenimientos m
                              where m.camion_id = c.id and m.tipo = 'aceite' order by m.fecha desc, m.id desc limit 1),
            'ultimas_llantas', (select jsonb_build_object('fecha', m.fecha, 'descripcion', m.descripcion) from public.mantenimientos m
                              where m.camion_id = c.id and m.tipo = 'llantas' order by m.fecha desc, m.id desc limit 1)) order by c.nombre)
        from public.camiones c where c.activo), '[]'));

  elsif a = 'mant_guardar' then
    v_id := public._n(p, 'id')::bigint;
    if not exists (select 1 from public.camiones where id = public._n(p, 'camion_id')::bigint) then
      return jsonb_build_object('ok', false, 'error', 'Escoja el camión.');
    end if;
    if coalesce(p->>'tipo', '') not in ('aceite','llantas','servicio','reparacion','otro') then
      return jsonb_build_object('ok', false, 'error', 'Escoja el tipo.');
    end if;
    if v_id is null then
      insert into public.mantenimientos(fecha, camion_id, tipo, descripcion, odometro, costo, creado_por)
      values (coalesce(public._d(p, 'fecha'), v_hoy), public._n(p, 'camion_id')::bigint, p->>'tipo', public._t(p, 'descripcion'),
              public._n(p, 'odometro')::int, coalesce(public._n(p, 'costo'), 0), v_u.id) returning id into v_id;
    else
      update public.mantenimientos set fecha = coalesce(public._d(p, 'fecha'), fecha), camion_id = public._n(p, 'camion_id')::bigint,
        tipo = p->>'tipo', descripcion = public._t(p, 'descripcion'), odometro = public._n(p, 'odometro')::int,
        costo = coalesce(public._n(p, 'costo'), 0) where id = v_id;
    end if;
    if public._n(p, 'odometro') is not null then
      update public.camiones set odometro = greatest(odometro, public._n(p, 'odometro')::int) where id = public._n(p, 'camion_id')::bigint;
    end if;
    return jsonb_build_object('ok', true, 'id', v_id);

  elsif a = 'mant_borrar' then
    delete from public.mantenimientos where id = public._n(p, 'id')::bigint;
    return jsonb_build_object('ok', true);

  elsif a = 'gastos_lista' then
    return jsonb_build_object('ok', true, 'gastos', coalesce((select jsonb_agg(to_jsonb(g) || jsonb_build_object('camion', c.nombre) order by g.fecha desc, g.id desc)
        from public.gastos g left join public.camiones c on c.id = g.camion_id
        where g.fecha between coalesce(public._d(p, 'desde'), date_trunc('month', v_hoy)::date) and coalesce(public._d(p, 'hasta'), v_hoy)), '[]'));

  elsif a = 'gasto_guardar' then
    v_id := public._n(p, 'id')::bigint;
    if coalesce(public._n(p, 'monto'), 0) <= 0 then return jsonb_build_object('ok', false, 'error', 'Escriba el monto.'); end if;
    if v_id is null then
      insert into public.gastos(fecha, camion_id, tipo, descripcion, monto, creado_por)
      values (coalesce(public._d(p, 'fecha'), v_hoy), public._n(p, 'camion_id')::bigint, coalesce(public._t(p, 'tipo'), 'otro'),
              public._t(p, 'descripcion'), public._n(p, 'monto'), v_u.id) returning id into v_id;
    else
      update public.gastos set fecha = coalesce(public._d(p, 'fecha'), fecha), camion_id = public._n(p, 'camion_id')::bigint,
        tipo = coalesce(public._t(p, 'tipo'), 'otro'), descripcion = public._t(p, 'descripcion'), monto = public._n(p, 'monto')
      where id = v_id;
    end if;
    return jsonb_build_object('ok', true, 'id', v_id);

  elsif a = 'gasto_borrar' then
    delete from public.gastos where id = public._n(p, 'id')::bigint;
    return jsonb_build_object('ok', true);

  elsif a = 'tablero' then
    return jsonb_build_object('ok', true) || public._tablero(p);
  end if;

  return jsonb_build_object('ok', false, 'error', 'Acción desconocida: ' || a);
exception
  when raise_exception then
    return jsonb_build_object('ok', false, 'error', sqlerrm);
  when foreign_key_violation then
    return jsonb_build_object('ok', false, 'error', 'No se puede: ese dato está en uso o no existe.');
  when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'Ese dato ya existe.');
  when check_violation or not_null_violation then
    return jsonb_build_object('ok', false, 'error', 'Faltan datos o hay un dato no válido.');
end $$;

-- ===== Permisos: nadie toca tablas; solo 3 funciones públicas =====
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
