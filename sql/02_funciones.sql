-- Transportes San Miguel · 02 · Funciones del servidor
-- La app solo puede llamar: login, buscar_usuarios y api(p_token, p jsonb).
-- Todo es SECURITY DEFINER con search_path = public, extensions.

-- ===== Ayudantes (privados) =====
create or replace function public._hoy() returns date
language sql stable set search_path = public, extensions as $$
  select (now() at time zone 'America/Costa_Rica')::date
$$;

create or replace function public._n(p jsonb, k text) returns numeric
language plpgsql immutable set search_path = public, extensions as $$
begin
  if p ? k and jsonb_typeof(p->k) <> 'null' and nullif(trim(p->>k),'') is not null then
    return replace(trim(p->>k), ',', '.')::numeric;
  end if;
  return null;
exception when others then
  raise exception 'Número no válido en %', k;
end $$;

create or replace function public._t(p jsonb, k text) returns text
language sql immutable set search_path = public, extensions as $$
  select nullif(trim(p->>k), '')
$$;

create or replace function public._d(p jsonb, k text) returns date
language plpgsql immutable set search_path = public, extensions as $$
begin
  return nullif(trim(p->>k), '')::date;
exception when others then
  raise exception 'Fecha no válida en %', k;
end $$;

create or replace function public._b(p jsonb, k text, def boolean) returns boolean
language sql immutable set search_path = public, extensions as $$
  select case when p ? k and jsonb_typeof(p->k) = 'boolean' then (p->>k)::boolean else def end
$$;

create or replace function public._perfil(u public.usuarios) returns jsonb
language sql stable set search_path = public, extensions as $$
  select jsonb_build_object('id', u.id, 'usuario', u.usuario, 'nombre', u.nombre, 'rol', u.rol,
    'debe_cambiar', u.debe_cambiar, 'camion_id', u.camion_id,
    'camion', (select c.nombre from public.camiones c where c.id = u.camion_id))
$$;

-- Costo estimado por km de un camión: el fijo, o lo real de los últimos 90 días
create or replace function public._costo_km(p_camion bigint) returns numeric
language plpgsql stable set search_path = public, extensions as $$
declare v_fijo numeric; v_costos numeric; v_km numeric; v_desde date := public._hoy() - 90;
begin
  select costo_km into v_fijo from public.camiones where id = p_camion;
  if coalesce(v_fijo, 0) > 0 then return v_fijo; end if;
  select coalesce(sum(km), 0) into v_km from public.viajes
    where camion_id = p_camion and fecha >= v_desde and estado in ('aprobado','facturado','pagado');
  if v_km <= 0 then return 0; end if;
  select coalesce((select sum(monto) from public.diesel where camion_id = p_camion and fecha >= v_desde and estado <> 'devuelto'), 0)
       + coalesce((select sum(costo) from public.mantenimientos where camion_id = p_camion and fecha >= v_desde), 0)
       + coalesce((select sum(monto) from public.gastos where camion_id = p_camion and fecha >= v_desde), 0)
    into v_costos;
  return round(v_costos / v_km);
end $$;

-- ===== Login =====
create or replace function public.buscar_usuarios(p_texto text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v text := lower(trim(coalesce(p_texto, '')));
begin
  if length(v) < 2 then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('usuario', usuario, 'nombre', nombre) order by nombre)
    from (select usuario, nombre from public.usuarios
          where activo and (usuario like replace(replace(v,'%',''),'_','\_') || '%'
                            or lower(nombre) like '%' || replace(replace(v,'%',''),'_','\_') || '%')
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
  delete from public.sesiones where ultimo < now() - interval '60 days';
  return jsonb_build_object('ok', true, 'token', v_token, 'perfil', public._perfil(v_u));
end $$;

-- ===== Tablero (solo administradores) =====
create or replace function public._tablero(p jsonb) returns jsonb
language plpgsql stable set search_path = public, extensions as $$
declare
  v_desde date := coalesce(public._d(p, 'desde'), date_trunc('month', public._hoy())::date);
  v_hasta date := coalesce(public._d(p, 'hasta'), public._hoy());
  v_cam bigint := public._n(p, 'camion_id')::bigint;
  v_cho bigint := public._n(p, 'chofer_id')::bigint;
  v_cli bigint := public._n(p, 'cliente_id')::bigint;
  v_mat bigint := public._n(p, 'material_id')::bigint;
  v_rut bigint := public._n(p, 'ruta_id')::bigint;
  v_pago text := public._t(p, 'pago');  -- aprobado | facturado | pagado | por_cobrar
  v_estimado boolean;
  v_dias int;
  v_res jsonb;
begin
  -- Si se filtra por algo del viaje (chofer, cliente, material, ruta, pago) los costos son estimados por km
  v_estimado := v_cho is not null or v_cli is not null or v_mat is not null or v_rut is not null or v_pago is not null;
  v_dias := v_hasta - v_desde;

  with
  vf as (  -- viajes del filtro (con ingreso)
    select v.* from public.viajes v
    where v.estado in ('aprobado','facturado','pagado')
      and (v_cam is null or v.camion_id = v_cam) and (v_cho is null or v.chofer_id = v_cho)
      and (v_cli is null or v.cliente_id = v_cli) and (v_mat is null or v.material_id = v_mat)
      and (v_rut is null or v.ruta_id = v_rut)
      and (v_pago is null or (v_pago = 'por_cobrar' and v.estado in ('aprobado','facturado')) or v.estado = v_pago)
  ),
  cam as (select c.* from public.camiones c where (v_cam is null or c.id = v_cam)),
  rango as (select * from vf where fecha between v_desde and v_hasta),
  costos_cam as (
    select c.id,
      coalesce((select sum(d.monto) from public.diesel d where d.camion_id = c.id and d.estado <> 'devuelto' and d.fecha between v_desde and v_hasta), 0) as diesel,
      coalesce((select sum(d.litros) from public.diesel d where d.camion_id = c.id and d.estado <> 'devuelto' and d.fecha between v_desde and v_hasta), 0) as litros,
      coalesce((select sum(m.costo) from public.mantenimientos m where m.camion_id = c.id and m.fecha between v_desde and v_hasta), 0) as mant,
      coalesce((select sum(m.costo) from public.mantenimientos m where m.camion_id = c.id and m.tipo in ('llantas','aceite') and m.fecha between v_desde and v_hasta), 0) as llantas_aceite,
      coalesce((select sum(g.monto) from public.gastos g where g.camion_id = c.id and g.fecha between v_desde and v_hasta), 0) as otros
    from cam c
  ),
  por_camion as (
    select c.id, c.nombre, c.rendimiento_ref,
      count(r.id) as viajes, coalesce(sum(r.km), 0) as km, coalesce(sum(r.tarifa), 0) as ingresos,
      coalesce(sum(r.costo_estimado), 0) as costo_est,
      cc.diesel, cc.litros, cc.mant, cc.llantas_aceite, cc.otros
    from cam c join costos_cam cc on cc.id = c.id
    left join rango r on r.camion_id = c.id
    group by c.id, c.nombre, c.rendimiento_ref, cc.diesel, cc.litros, cc.mant, cc.llantas_aceite, cc.otros
  ),
  -- promedio km/L de cada camión en los últimos 6 meses (referencia para la alerta)
  ref as (
    select c.id,
      case when coalesce(c.rendimiento_ref,0) > 0 then c.rendimiento_ref else
        (select case when sum(d.litros) > 0 then
           (select coalesce(sum(v.km),0) from public.viajes v where v.camion_id = c.id and v.estado in ('aprobado','facturado','pagado') and v.fecha >= v_hasta - 180 and v.fecha <= v_hasta) / sum(d.litros)
         end
         from public.diesel d where d.camion_id = c.id and d.estado <> 'devuelto' and d.fecha >= v_hasta - 180 and d.fecha <= v_hasta)
      end as kml_ref
    from cam c
  ),
  ranking as (
    select pc.*, (case when v_estimado then pc.costo_est else pc.diesel + pc.mant + pc.otros end) as costos,
      case when pc.litros > 0 and not v_estimado then round(pc.km / pc.litros, 2) end as kml,
      rf.kml_ref
    from por_camion pc join ref rf on rf.id = pc.id
    where pc.viajes > 0 or (not v_estimado and (pc.diesel + pc.mant + pc.otros) > 0)
  ),
  generales as (
    select coalesce(sum(g.monto), 0) as monto from public.gastos g
    where g.camion_id is null and g.fecha between v_desde and v_hasta and v_cam is null and not v_estimado
  ),
  meses as (
    select generate_series(date_trunc('month', v_hasta) - interval '5 months', date_trunc('month', v_hasta), interval '1 month')::date as m
  ),
  por_mes as (
    select ms.m,
      coalesce((select sum(v.tarifa) from vf v where date_trunc('month', v.fecha) = ms.m), 0) as ingresos,
      case when v_estimado then
        coalesce((select sum(v.costo_estimado) from vf v where date_trunc('month', v.fecha) = ms.m), 0)
      else
        coalesce((select sum(d.monto) from public.diesel d where d.estado <> 'devuelto' and (v_cam is null or d.camion_id = v_cam) and date_trunc('month', d.fecha) = ms.m), 0)
        + coalesce((select sum(x.costo) from public.mantenimientos x where (v_cam is null or x.camion_id = v_cam) and date_trunc('month', x.fecha) = ms.m), 0)
        + coalesce((select sum(g.monto) from public.gastos g where (case when v_cam is null then true else g.camion_id = v_cam end) and date_trunc('month', g.fecha) = ms.m), 0)
      end as costos
    from meses ms
  ),
  por_ruta as (
    select coalesce(ru.origen || ' → ' || cl.nombre, cl.nombre, 'Sin ruta') as nombre, max(ru.km) as km,
           sum(r.tarifa) as ingresos, count(*) as viajes
    from rango r left join public.rutas ru on ru.id = r.ruta_id left join public.clientes cl on cl.id = r.cliente_id
    group by 1 order by 3 desc limit 8
  ),
  por_cobrar as (
    select cl.nombre, sum(v.tarifa) as monto, count(*) as viajes, (public._hoy() - min(v.fecha)) as dias
    from vf v join public.clientes cl on cl.id = v.cliente_id
    where v.estado in ('aprobado','facturado')
    group by cl.nombre order by 2 desc
  ),
  previo as (  -- mismo período, un mes antes
    select coalesce(sum(v.tarifa), 0) as ingresos, coalesce(sum(v.costo_estimado), 0) as costo_est
    from vf v where v.fecha between (v_desde - interval '1 month')::date and (v_hasta - interval '1 month')::date
  ),
  previo_costos as (
    select coalesce((select sum(d.monto) from public.diesel d where d.estado <> 'devuelto' and (v_cam is null or d.camion_id = v_cam) and d.fecha between (v_desde - interval '1 month')::date and (v_hasta - interval '1 month')::date), 0)
         + coalesce((select sum(x.costo) from public.mantenimientos x where (v_cam is null or x.camion_id = v_cam) and x.fecha between (v_desde - interval '1 month')::date and (v_hasta - interval '1 month')::date), 0)
         + coalesce((select sum(g.monto) from public.gastos g where (case when v_cam is null then true else g.camion_id = v_cam end) and g.fecha between (v_desde - interval '1 month')::date and (v_hasta - interval '1 month')::date), 0) as costos
  ),
  anio as (
    select coalesce(sum(v.tarifa), 0) as ingresos, coalesce(sum(v.costo_estimado), 0) as costo_est
    from vf v where v.fecha between date_trunc('year', v_hasta)::date and v_hasta
  ),
  anio_costos as (
    select coalesce((select sum(d.monto) from public.diesel d where d.estado <> 'devuelto' and (v_cam is null or d.camion_id = v_cam) and d.fecha between date_trunc('year', v_hasta)::date and v_hasta), 0)
         + coalesce((select sum(x.costo) from public.mantenimientos x where (v_cam is null or x.camion_id = v_cam) and x.fecha between date_trunc('year', v_hasta)::date and v_hasta), 0)
         + coalesce((select sum(g.monto) from public.gastos g where (case when v_cam is null then true else g.camion_id = v_cam end) and g.fecha between date_trunc('year', v_hasta)::date and v_hasta), 0) as costos
  )
  select jsonb_build_object(
    'desde', v_desde, 'hasta', v_hasta, 'costos_estimados', v_estimado,
    'ingresos', (select coalesce(sum(ingresos),0) from ranking),
    'costos', (select coalesce(sum(costos),0) from ranking) + (select monto from generales),
    'gastos_generales', (select monto from generales),
    'diesel', (select coalesce(sum(diesel),0) from ranking),
    'km', (select coalesce(sum(km),0) from ranking),
    'viajes', (select coalesce(sum(viajes),0) from ranking),
    'litros', (select coalesce(sum(litros),0) from ranking),
    'previo', (select jsonb_build_object('ingresos', p.ingresos,
                 'costos', case when v_estimado then p.costo_est else pc.costos end)
               from previo p, previo_costos pc),
    'anio', (select jsonb_build_object('ingresos', a.ingresos,
                 'costos', case when v_estimado then a.costo_est else ac.costos end)
               from anio a, anio_costos ac),
    'ranking', coalesce((select jsonb_agg(jsonb_build_object(
        'id', id, 'nombre', nombre, 'viajes', viajes, 'km', km, 'ingresos', ingresos, 'costos', costos,
        'ganancia', ingresos - costos, 'por_km', case when km > 0 then round((ingresos - costos) / km) end,
        'litros', litros, 'diesel', diesel, 'kml', kml, 'kml_ref', round(kml_ref, 2),
        'llantas_aceite_km', case when km > 0 and not v_estimado then round(llantas_aceite / km) end,
        'llantas_aceite', llantas_aceite,
        'alerta', case when kml is not null and kml_ref > 0 and kml < kml_ref * 0.85
                       then round((1 - kml / kml_ref) * 100) end
      ) order by ingresos - costos desc) from ranking), '[]'::jsonb),
    'por_mes', (select jsonb_agg(jsonb_build_object('mes', m, 'ingresos', ingresos, 'costos', costos, 'ganancia', ingresos - costos) order by m) from por_mes),
    'por_ruta', coalesce((select jsonb_agg(to_jsonb(r)) from por_ruta r), '[]'::jsonb),
    'por_cobrar', coalesce((select jsonb_agg(to_jsonb(c)) from por_cobrar c), '[]'::jsonb)
  ) into v_res;
  return v_res;
end $$;

-- ===== Router principal =====
create or replace function public.api(p_token text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_u public.usuarios;
  a text := coalesce(p->>'action', '');
  v_id bigint;
  v_foto bigint;
  v_res jsonb;
  v_hoy date := public._hoy();
  r record;
begin
  -- Sesión
  select u.* into v_u from public.sesiones s join public.usuarios u on u.id = s.usuario_id
    where s.token = p_token and u.activo and s.ultimo > now() - interval '60 days';
  if v_u.id is null then
    return jsonb_build_object('ok', false, 'error', 'Su sesión terminó. Vuelva a entrar.', 'sesion', false);
  end if;
  update public.sesiones set ultimo = now() where token = p_token and ultimo < now() - interval '5 minutes';

  -- ----- Para todos -----
  if a = 'yo' then
    return jsonb_build_object('ok', true, 'perfil', public._perfil(v_u));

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

  if a = 'catalogos' then
    -- Lo que necesita la app para escoger (sin precios para choferes)
    return jsonb_build_object('ok', true,
      'camiones', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'nombre', c.nombre, 'placa', c.placa) order by c.nombre)
          from public.camiones c where c.activo and (v_u.rol = 'admin' or v_u.camion_id is null or c.id = v_u.camion_id)), '[]'),
      'clientes', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'nombre', c.nombre) order by c.nombre)
          from public.clientes c where c.activo), '[]'),
      'materiales', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'nombre', m.nombre) order by m.nombre)
          from public.materiales m where m.activo), '[]'),
      'rutas', coalesce((select jsonb_agg(jsonb_build_object('id', ru.id, 'origen', ru.origen, 'cliente_id', ru.cliente_id,
              'cliente', cl.nombre, 'km', ru.km) || case when v_u.rol = 'admin' then jsonb_build_object('tarifa', ru.tarifa) else '{}'::jsonb end
              order by cl.nombre, ru.origen)
          from public.rutas ru join public.clientes cl on cl.id = ru.cliente_id where ru.activo and cl.activo), '[]'),
      'choferes', case when v_u.rol = 'admin' then coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'nombre', u.nombre) order by u.nombre)
          from public.usuarios u where u.activo and u.rol = 'chofer'), '[]') else '[]'::jsonb end);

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
        select id, foto_id into v_id, v_foto from public.viajes
          where id = public._n(p, 'id')::bigint and chofer_id = v_u.id and estado = 'devuelto';
        if v_id is null then return jsonb_build_object('ok', false, 'error', 'Ese viaje ya no se puede corregir.'); end if;
      end if;
      if public._t(p, 'foto') is not null then
        if length(p->>'foto') > 3000000 then return jsonb_build_object('ok', false, 'error', 'La foto es muy pesada.'); end if;
        insert into public.fotos(datos, subida_por) values (p->>'foto', v_u.id) returning id into v_foto;
      end if;
      if v_foto is null then return jsonb_build_object('ok', false, 'error', 'Falta la foto de la boleta.'); end if;
      if a = 'viaje_nuevo' then
        insert into public.viajes(fecha, camion_id, chofer_id, cliente_id, material_id, ruta_id, km, guia, tarifa, costo_estimado, foto_id)
        values (v_hoy, v_cam, v_u.id, v_ruta.cliente_id, public._n(p, 'material_id')::bigint, v_ruta.id, v_ruta.km,
                public._t(p, 'guia'), v_ruta.tarifa, round(v_ruta.km * public._costo_km(v_cam)), v_foto)
        returning id into v_id;
      else
        update public.viajes set camion_id = v_cam, cliente_id = v_ruta.cliente_id, material_id = public._n(p, 'material_id')::bigint,
          ruta_id = v_ruta.id, km = v_ruta.km, guia = public._t(p, 'guia'), tarifa = v_ruta.tarifa,
          costo_estimado = round(v_ruta.km * public._costo_km(v_cam)), foto_id = v_foto, estado = 'por_revisar'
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
      insert into public.diesel(fecha, camion_id, chofer_id, litros, monto, odometro, foto_id, estado)
      values (case when v_u.rol = 'admin' then coalesce(public._d(p, 'fecha'), v_hoy) else v_hoy end,
              v_cam, case when v_u.rol = 'admin' then public._n(p, 'chofer_id')::bigint else v_u.id end,
              public._n(p, 'litros'), public._n(p, 'monto'), public._n(p, 'odometro')::int, v_foto,
              case when v_u.rol = 'admin' then 'aprobado' else 'por_revisar' end)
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
            'foto_id', v.foto_id, 'ruta_id', v.ruta_id, 'material_id', v.material_id, 'camion_id', v.camion_id) order by v.fecha desc, v.id desc)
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

  if a = 'admin_datos' then
    return jsonb_build_object('ok', true,
      'camiones', coalesce((select jsonb_agg(to_jsonb(c) order by c.activo desc, c.nombre) from public.camiones c), '[]'),
      'clientes', coalesce((select jsonb_agg(to_jsonb(c) order by c.activo desc, c.nombre) from public.clientes c), '[]'),
      'materiales', coalesce((select jsonb_agg(to_jsonb(m) order by m.activo desc, m.nombre) from public.materiales m), '[]'),
      'rutas', coalesce((select jsonb_agg(to_jsonb(ru) || jsonb_build_object('cliente', cl.nombre) order by ru.activo desc, cl.nombre, ru.origen)
          from public.rutas ru join public.clientes cl on cl.id = ru.cliente_id), '[]'),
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
      if v_id is null then
        if length(coalesce(p->>'clave', '')) < 4 then
          return jsonb_build_object('ok', false, 'error', 'La contraseña inicial debe tener al menos 4 caracteres.');
        end if;
        insert into public.usuarios(usuario, nombre, rol, clave_hash, debe_cambiar, activo, cedula, telefono, licencia_vence, camion_id)
        values (v_usr, public._t(p, 'nombre'), v_rol, crypt(p->>'clave', gen_salt('bf', 10)), true, v_activo,
                public._t(p, 'cedula'), public._t(p, 'telefono'), public._d(p, 'licencia_vence'), public._n(p, 'camion_id')::bigint)
        returning id into v_id;
      else
        update public.usuarios set usuario = v_usr, nombre = public._t(p, 'nombre'), rol = v_rol, activo = v_activo,
          cedula = public._t(p, 'cedula'), telefono = public._t(p, 'telefono'), licencia_vence = public._d(p, 'licencia_vence'),
          camion_id = public._n(p, 'camion_id')::bigint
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
    end if;
    return jsonb_build_object('ok', true, 'id', v_id);

  elsif a = 'cliente_guardar' then
    v_id := public._n(p, 'id')::bigint;
    if public._t(p, 'nombre') is null then return jsonb_build_object('ok', false, 'error', 'Escriba el nombre del cliente.'); end if;
    if exists (select 1 from public.clientes where lower(nombre) = lower(public._t(p, 'nombre')) and id is distinct from v_id) then
      return jsonb_build_object('ok', false, 'error', 'Ese cliente ya existe.');
    end if;
    if v_id is null then
      insert into public.clientes(nombre, telefono, notas, activo)
      values (public._t(p, 'nombre'), public._t(p, 'telefono'), public._t(p, 'notas'), public._b(p, 'activo', true)) returning id into v_id;
    else
      update public.clientes set nombre = public._t(p, 'nombre'), telefono = public._t(p, 'telefono'), notas = public._t(p, 'notas'),
        activo = public._b(p, 'activo', true) where id = v_id;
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
            'cliente', cl.nombre, 'material', m.nombre, 'origen', ru.origen) order by v.fecha desc, v.id desc)
        from public.viajes v join public.camiones c on c.id = v.camion_id left join public.usuarios u on u.id = v.chofer_id
        left join public.clientes cl on cl.id = v.cliente_id left join public.materiales m on m.id = v.material_id
        left join public.rutas ru on ru.id = v.ruta_id
        where v.fecha between coalesce(public._d(p, 'desde'), date_trunc('month', v_hoy)::date) and coalesce(public._d(p, 'hasta'), v_hoy)
          and (public._n(p, 'camion_id') is null or v.camion_id = public._n(p, 'camion_id')::bigint)
          and (public._n(p, 'chofer_id') is null or v.chofer_id = public._n(p, 'chofer_id')::bigint)
          and (public._n(p, 'cliente_id') is null or v.cliente_id = public._n(p, 'cliente_id')::bigint)
          and (public._n(p, 'material_id') is null or v.material_id = public._n(p, 'material_id')::bigint)
          and (public._n(p, 'ruta_id') is null or v.ruta_id = public._n(p, 'ruta_id')::bigint)
          and (public._t(p, 'estado') is null or v.estado = p->>'estado'
               or (p->>'estado' = 'por_cobrar' and v.estado in ('aprobado','facturado')))), '[]'));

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
                                  costo_estimado, estado, nota, foto_id, factura, revisado_por, revisado)
        values (coalesce(public._d(p, 'fecha'), v_hoy), public._n(p, 'camion_id')::bigint, public._n(p, 'chofer_id')::bigint,
                coalesce(v_ruta.cliente_id, public._n(p, 'cliente_id')::bigint), public._n(p, 'material_id')::bigint, v_ruta.id,
                coalesce(public._n(p, 'km'), v_ruta.km, 0), public._t(p, 'guia'), public._n(p, 'toneladas'),
                coalesce(public._n(p, 'tarifa'), v_ruta.tarifa, 0),
                round(coalesce(public._n(p, 'km'), v_ruta.km, 0) * public._costo_km(public._n(p, 'camion_id')::bigint)),
                v_estado, public._t(p, 'nota'), v_foto, public._t(p, 'factura'), v_u.id, now())
        returning id into v_id;
      else
        update public.viajes set fecha = coalesce(public._d(p, 'fecha'), fecha), camion_id = public._n(p, 'camion_id')::bigint,
          chofer_id = public._n(p, 'chofer_id')::bigint, cliente_id = coalesce(v_ruta.cliente_id, public._n(p, 'cliente_id')::bigint),
          material_id = public._n(p, 'material_id')::bigint, ruta_id = v_ruta.id, km = coalesce(public._n(p, 'km'), v_ruta.km, 0),
          guia = public._t(p, 'guia'), toneladas = public._n(p, 'toneladas'), tarifa = coalesce(public._n(p, 'tarifa'), 0),
          costo_estimado = round(coalesce(public._n(p, 'km'), v_ruta.km, 0) * public._costo_km(public._n(p, 'camion_id')::bigint)),
          estado = v_estado, nota = public._t(p, 'nota'), foto_id = coalesce(v_foto, foto_id), factura = public._t(p, 'factura'),
          fecha_factura = case when v_estado in ('facturado','pagado') then coalesce(fecha_factura, v_hoy) else fecha_factura end,
          fecha_pago = case when v_estado = 'pagado' then coalesce(fecha_pago, v_hoy) else null end,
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
    delete from public.viajes where id = public._n(p, 'id')::bigint returning foto_id into v_foto;
    if v_foto is not null then delete from public.fotos where id = v_foto; end if;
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
      odometro = public._n(p, 'odometro')::int, estado = coalesce(public._t(p, 'estado'), 'aprobado'), nota = public._t(p, 'nota')
    where id = v_id returning camion_id into v_foto;
    if not found then return jsonb_build_object('ok', false, 'error', 'Registro no encontrado.'); end if;
    if public._n(p, 'odometro') is not null and coalesce(public._t(p, 'estado'), 'aprobado') = 'aprobado' then
      update public.camiones set odometro = greatest(odometro, public._n(p, 'odometro')::int) where id = v_foto;
    end if;
    return jsonb_build_object('ok', true, 'id', v_id);

  elsif a = 'diesel_borrar' then
    delete from public.diesel where id = public._n(p, 'id')::bigint returning foto_id into v_foto;
    if v_foto is not null then delete from public.fotos where id = v_foto; end if;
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
