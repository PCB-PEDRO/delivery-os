-- 0011_order_tracking_and_courier_location.sql
-- Idempotent migration for public order tracking token and live courier order location

alter table public.orders
  add column if not exists tracking_token uuid;

update public.orders
  set tracking_token = gen_random_uuid()
  where tracking_token is null;

alter table public.orders
  alter column tracking_token set default gen_random_uuid();

alter table public.orders
  alter column tracking_token set not null;

create unique index if not exists orders_tracking_token_uidx
  on public.orders (tracking_token);

create table if not exists public.order_live_locations (
  order_id uuid primary key references public.orders(id) on delete cascade,
  courier_id uuid references public.profiles(id) on delete set null,
  lat double precision not null,
  lng double precision not null,
  accuracy double precision,
  heading double precision,
  updated_at timestamptz not null default now()
);

create index if not exists idx_order_live_locations_courier
  on public.order_live_locations (courier_id);

alter table public.order_live_locations enable row level security;

revoke all on table public.order_live_locations from anon;
grant all on table public.order_live_locations to service_role;
grant select, insert, update, delete on table public.order_live_locations to authenticated;

drop policy if exists "Staff manage order_live_locations" on public.order_live_locations;
create policy "Staff manage order_live_locations"
  on public.order_live_locations for all
  to authenticated
  using (public.is_staff())
  with check (public.is_staff());

drop policy if exists "Couriers manage own order_live_locations" on public.order_live_locations;
create policy "Couriers manage own order_live_locations"
  on public.order_live_locations for all
  to authenticated
  using (public.is_courier() and courier_id = auth.uid())
  with check (public.is_courier() and courier_id = auth.uid());
