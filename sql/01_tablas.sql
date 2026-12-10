-- Transportes San Miguel · 01 · Tablas
-- Todas las tablas con RLS activado y SIN políticas: la app solo entra por las funciones login, buscar_usuarios y api.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.camiones (
  id bigint generated always as identity primary key,
  nombre text not null,
  placa text,
  marca text,
  anio int,
  odometro int not null default 0,
  aceite_cada_km int not null default 10000,
  costo_km numeric not null default 0,          -- costo estimado por km (0 = se calcula solo)
  rendimiento_ref numeric not null default 0,   -- km/L normal (0 = promedio del camión)
  notas text,
  activo boolean not null default true,
  creado timestamptz not null default now()
);

create table if not exists public.usuarios (
  id bigint generated always as identity primary key,
  usuario text not null unique,
  nombre text not null,
  rol text not null check (rol in ('admin','chofer')),
  clave_hash text not null,
  debe_cambiar boolean not null default true,
  activo boolean not null default true,
  cedula text,
  telefono text,
  licencia_vence date,
  camion_id bigint references public.camiones(id) on delete set null,
  creado timestamptz not null default now()
);

create table if not exists public.sesiones (
  token text primary key,
  usuario_id bigint not null references public.usuarios(id) on delete cascade,
  creado timestamptz not null default now(),
  ultimo timestamptz not null default now()
);
create index if not exists sesiones_usuario_idx on public.sesiones(usuario_id);

create table if not exists public.intentos_login (
  id bigint generated always as identity primary key,
  usuario text not null,
  momento timestamptz not null default now(),
  ok boolean not null
);
create index if not exists intentos_login_idx on public.intentos_login(usuario, momento);

create table if not exists public.clientes (
  id bigint generated always as identity primary key,
  nombre text not null unique,
  telefono text,
  notas text,
  activo boolean not null default true,
  creado timestamptz not null default now()
);

create table if not exists public.materiales (
  id bigint generated always as identity primary key,
  nombre text not null unique,
  activo boolean not null default true
);

create table if not exists public.rutas (
  id bigint generated always as identity primary key,
  origen text not null,
  cliente_id bigint not null references public.clientes(id),
  km numeric not null default 0,
  tarifa numeric not null default 0,  -- tarifa sugerida por viaje
  activo boolean not null default true,
  creado timestamptz not null default now()
);

create table if not exists public.fotos (
  id bigint generated always as identity primary key,
  datos text not null,          -- imagen JPEG comprimida (data URL)
  subida_por bigint references public.usuarios(id) on delete set null,
  creado timestamptz not null default now()
);

create table if not exists public.viajes (
  id bigint generated always as identity primary key,
  fecha date not null default ((now() at time zone 'America/Costa_Rica')::date),
  camion_id bigint not null references public.camiones(id),
  chofer_id bigint references public.usuarios(id) on delete set null,
  cliente_id bigint references public.clientes(id),
  material_id bigint references public.materiales(id),
  ruta_id bigint references public.rutas(id),
  km numeric not null default 0,
  guia text,
  toneladas numeric,
  tarifa numeric not null default 0,
  costo_estimado numeric not null default 0,
  estado text not null default 'por_revisar'
    check (estado in ('por_revisar','devuelto','aprobado','facturado','pagado')),
  nota text,
  foto_id bigint references public.fotos(id) on delete set null,
  factura text,
  fecha_factura date,
  fecha_pago date,
  revisado_por bigint references public.usuarios(id) on delete set null,
  revisado timestamptz,
  creado timestamptz not null default now()
);
create index if not exists viajes_fecha_idx on public.viajes(fecha);
create index if not exists viajes_estado_idx on public.viajes(estado);
create index if not exists viajes_chofer_idx on public.viajes(chofer_id);
create index if not exists viajes_camion_idx on public.viajes(camion_id);

create table if not exists public.diesel (
  id bigint generated always as identity primary key,
  fecha date not null default ((now() at time zone 'America/Costa_Rica')::date),
  camion_id bigint not null references public.camiones(id),
  chofer_id bigint references public.usuarios(id) on delete set null,
  litros numeric not null default 0,
  monto numeric not null default 0,
  odometro int,
  foto_id bigint references public.fotos(id) on delete set null,
  estado text not null default 'por_revisar' check (estado in ('por_revisar','devuelto','aprobado')),
  nota text,
  creado timestamptz not null default now()
);
create index if not exists diesel_fecha_idx on public.diesel(fecha);

create table if not exists public.mantenimientos (
  id bigint generated always as identity primary key,
  fecha date not null default ((now() at time zone 'America/Costa_Rica')::date),
  camion_id bigint not null references public.camiones(id),
  tipo text not null check (tipo in ('aceite','llantas','servicio','reparacion','otro')),
  descripcion text,
  odometro int,
  costo numeric not null default 0,
  creado_por bigint references public.usuarios(id) on delete set null,
  creado timestamptz not null default now()
);
create index if not exists mant_fecha_idx on public.mantenimientos(fecha);

create table if not exists public.gastos (
  id bigint generated always as identity primary key,
  fecha date not null default ((now() at time zone 'America/Costa_Rica')::date),
  camion_id bigint references public.camiones(id),  -- vacío = gasto general
  tipo text not null default 'otro',                -- salario, peaje, seguro, marchamo, otro
  descripcion text,
  monto numeric not null default 0,
  creado_por bigint references public.usuarios(id) on delete set null,
  creado timestamptz not null default now()
);
create index if not exists gastos_fecha_idx on public.gastos(fecha);

do $$
declare t text;
begin
  foreach t in array array['camiones','usuarios','sesiones','intentos_login','clientes','materiales',
                           'rutas','fotos','viajes','diesel','mantenimientos','gastos'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;
