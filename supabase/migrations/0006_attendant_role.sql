-- =============================================================================
-- Migration 0006: Attendant Role (ATTENDANT) & Staff RLS Policies
-- Idempotent migration updating profiles_role_check, creating public.is_staff(),
-- and granting operational table access to active ADMIN and ATTENDANT profiles.
-- =============================================================================

-- 1. Update public.profiles.role CHECK constraint idempotently
do $$
declare
  v_constraint_name text;
begin
  for v_constraint_name in
    select conname
    from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%role%'
  loop
    execute format('alter table public.profiles drop constraint if exists %I', v_constraint_name);
  end loop;
end $$;

alter table public.profiles
  add constraint profiles_role_check
  check (role in ('ADMIN', 'ATTENDANT', 'COURIER'));

-- 2. Create public.is_staff() helper function (ADMIN or ATTENDANT, active = true)
create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role in ('ADMIN', 'ATTENDANT')
      and active = true
  );
$$;

grant execute on function public.is_staff() to authenticated, service_role;

-- 3. Profiles RLS: keep write strictly is_admin(), allow staff to read profiles
drop policy if exists "Users read own profile or admin reads all" on public.profiles;
create policy "Users read own profile or admin reads all"
  on public.profiles for select
  to authenticated
  using (id = auth.uid() or public.is_staff());

-- 4. Orders RLS: staff can read, insert, and update operational orders; only ADMIN deletes
drop policy if exists "Admins and assigned couriers read orders" on public.orders;
create policy "Admins and assigned couriers read orders"
  on public.orders for select
  to authenticated
  using (public.is_staff() or courier_id = auth.uid());

drop policy if exists "Admins and assigned couriers update orders" on public.orders;
create policy "Admins and assigned couriers update orders"
  on public.orders for update
  to authenticated
  using (public.is_staff() or courier_id = auth.uid())
  with check (public.is_staff() or courier_id = auth.uid());

drop policy if exists "Admins insert and delete orders" on public.orders;
create policy "Admins insert and delete orders"
  on public.orders for insert
  to authenticated
  with check (public.is_staff());

drop policy if exists "Admins delete orders" on public.orders;
create policy "Admins delete orders"
  on public.orders for delete
  to authenticated
  using (public.is_admin());

-- 5. Order Items RLS
drop policy if exists "Admins read and manage order_items" on public.order_items;
create policy "Admins read and manage order_items"
  on public.order_items for select
  to authenticated
  using (
    public.is_staff()
    or exists (
      select 1
      from public.orders o
      where o.id = order_id
        and o.courier_id = auth.uid()
    )
  );

drop policy if exists "Admins write order_items" on public.order_items;
create policy "Admins write order_items"
  on public.order_items for all
  to authenticated
  using (public.is_staff())
  with check (public.is_staff());

-- 6. Courier Locations RLS: staff can read all courier locations
drop policy if exists "Couriers update own location and admins read all" on public.courier_locations;
create policy "Couriers update own location and admins read all"
  on public.courier_locations for select
  to authenticated
  using (courier_id = auth.uid() or public.is_staff());

-- 7. Customers Directory RLS: staff can manage customers
drop policy if exists "Admins manage customers" on public.customers;
create policy "Admins manage customers"
  on public.customers for all
  to authenticated
  using (public.is_staff())
  with check (public.is_staff());

-- 8. Cash Registers & Movements RLS: staff can operate cash register
drop policy if exists "Admins manage cash_registers" on public.cash_registers;
create policy "Admins manage cash_registers"
  on public.cash_registers for all
  to authenticated
  using (public.is_staff())
  with check (public.is_staff());

drop policy if exists "Admins manage cash_register_movements" on public.cash_register_movements;
create policy "Admins manage cash_register_movements"
  on public.cash_register_movements for all
  to authenticated
  using (public.is_staff())
  with check (public.is_staff());

-- 9. Explicit privileges for authenticated and service_role
grant select, insert, update on public.orders to authenticated;
grant delete on public.orders to authenticated;
grant select, insert, update, delete on public.order_items to authenticated;
grant select, insert, update, delete on public.customers to authenticated;
grant select, insert, update, delete on public.cash_registers to authenticated;
grant select, insert, update, delete on public.cash_register_movements to authenticated;
grant select on public.courier_locations, public.profiles to authenticated;

grant all on public.orders,
  public.order_items,
  public.customers,
  public.cash_registers,
  public.cash_register_movements,
  public.courier_locations,
  public.profiles
  to service_role;
