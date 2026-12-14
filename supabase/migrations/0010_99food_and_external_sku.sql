-- =============================================================================
-- Migration 0010: 99Food Integration & External SKU Code (products / addon_items)
-- Idempotent migration keeping existing RLS restrictions (ADMIN write-only).
-- =============================================================================

-- 1. Update public.orders.origin check constraint to include '99FOOD'
do $$
declare
  c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.orders'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ~* '\yorigin\y'
  loop
    execute format('alter table public.orders drop constraint if exists %I', c.conname);
  end loop;
end $$;

alter table public.orders
  add constraint orders_origin_check
    check (origin in ('OWN_MENU', 'IFOOD', '99FOOD', 'COUNTER'));

-- 2. Partial unique index for absolute webhook idempotency per origin
create unique index if not exists idx_orders_origin_external_id_unique
  on public.orders (origin, external_id)
  where external_id is not null;

-- 3. Add optional external_code (SKU) to products and addon_items
alter table public.products
  add column if not exists external_code text;

alter table public.addon_items
  add column if not exists external_code text;

create index if not exists idx_products_external_code_lower
  on public.products ((lower(trim(external_code))))
  where external_code is not null;

create index if not exists idx_addon_items_external_code_lower
  on public.addon_items ((lower(trim(external_code))))
  where external_code is not null;

-- 4. Add 99Food store configuration columns to public.store_settings
alter table public.store_settings
  add column if not exists ninety_nine_food_enabled boolean not null default false,
  add column if not exists ninety_nine_food_store_id text,
  add column if not exists ninety_nine_food_auto_accept boolean not null default false;

-- 5. Explicit Grants
grant select, insert, update, delete on
  public.orders,
  public.products,
  public.addon_items,
  public.store_settings
  to authenticated;

grant all on
  public.orders,
  public.products,
  public.addon_items,
  public.store_settings
  to service_role;
