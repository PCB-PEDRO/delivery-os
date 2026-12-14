-- =============================================================================
-- Migration 0009: Inventory Control (Unit & Weight Portions) & Combo Cascade
-- Idempotent tables, constraints, indexes, and RLS policies.
-- =============================================================================

-- 1. Inventory Items
create table if not exists public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  unit_type text not null check (unit_type in ('UNIT', 'WEIGHT_PORTION')),
  current_quantity numeric(12, 3) not null default 0,
  portion_weight_grams numeric(10, 2),
  min_quantity numeric(12, 3) not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint inventory_items_portion_weight_check check (
    unit_type = 'UNIT'
    or (
      unit_type = 'WEIGHT_PORTION'
      and portion_weight_grams is not null
      and portion_weight_grams > 0
    )
  )
);

create index if not exists idx_inventory_items_active_name
  on public.inventory_items (active, name);

-- 2. Inventory Movements
create table if not exists public.inventory_movements (
  id uuid primary key default gen_random_uuid(),
  inventory_item_id uuid not null references public.inventory_items(id) on delete cascade,
  type text not null check (type in ('RESTOCK', 'SALE', 'CANCEL_RESTORE', 'ADJUSTMENT', 'WASTE')),
  quantity_delta numeric(12, 3) not null,
  order_id uuid references public.orders(id) on delete set null,
  order_item_id uuid references public.order_items(id) on delete set null,
  reason text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

-- Partial unique index guaranteeing idempotent SALE deduction and CANCEL_RESTORE per order_item
create unique index if not exists idx_inventory_movements_idempotent
  on public.inventory_movements (inventory_item_id, order_item_id, type)
  where order_item_id is not null;

create index if not exists idx_inventory_movements_item_created
  on public.inventory_movements (inventory_item_id, created_at desc);

create index if not exists idx_inventory_movements_order
  on public.inventory_movements (order_id);

-- 3. Product Inventory Recipes
create table if not exists public.product_inventory_recipes (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  inventory_item_id uuid not null references public.inventory_items(id) on delete cascade,
  quantity_consumed numeric(10, 3) not null check (quantity_consumed > 0),
  unique (product_id, inventory_item_id)
);

create index if not exists idx_product_recipes_product
  on public.product_inventory_recipes (product_id);

-- 4. Addon Inventory Recipes
create table if not exists public.addon_inventory_recipes (
  id uuid primary key default gen_random_uuid(),
  addon_item_id uuid not null references public.addon_items(id) on delete cascade,
  inventory_item_id uuid not null references public.inventory_items(id) on delete cascade,
  quantity_consumed numeric(10, 3) not null check (quantity_consumed > 0),
  unique (addon_item_id, inventory_item_id)
);

create index if not exists idx_addon_recipes_addon
  on public.addon_inventory_recipes (addon_item_id);

-- 5. Combo Cascade link on addon_items & product_id tracking on order_items
alter table public.addon_items
  add column if not exists linked_product_id uuid references public.products(id) on delete set null;

create index if not exists idx_addon_items_linked_product
  on public.addon_items (linked_product_id);

alter table public.order_items
  add column if not exists product_id uuid references public.products(id) on delete set null;

create index if not exists idx_order_items_product
  on public.order_items (product_id);

-- 6. RLS Policies (read for staff, management strictly for admin)
alter table public.inventory_items enable row level security;
alter table public.inventory_movements enable row level security;
alter table public.product_inventory_recipes enable row level security;
alter table public.addon_inventory_recipes enable row level security;

drop policy if exists "Staff read inventory_items" on public.inventory_items;
create policy "Staff read inventory_items"
  on public.inventory_items for select
  to authenticated
  using (public.is_staff());

drop policy if exists "Admins manage inventory_items" on public.inventory_items;
create policy "Admins manage inventory_items"
  on public.inventory_items for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Staff read inventory_movements" on public.inventory_movements;
create policy "Staff read inventory_movements"
  on public.inventory_movements for select
  to authenticated
  using (public.is_staff());

drop policy if exists "Admins manage inventory_movements" on public.inventory_movements;
create policy "Admins manage inventory_movements"
  on public.inventory_movements for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Staff read product_inventory_recipes" on public.product_inventory_recipes;
create policy "Staff read product_inventory_recipes"
  on public.product_inventory_recipes for select
  to authenticated
  using (public.is_staff());

drop policy if exists "Admins manage product_inventory_recipes" on public.product_inventory_recipes;
create policy "Admins manage product_inventory_recipes"
  on public.product_inventory_recipes for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Staff read addon_inventory_recipes" on public.addon_inventory_recipes;
create policy "Staff read addon_inventory_recipes"
  on public.addon_inventory_recipes for select
  to authenticated
  using (public.is_staff());

drop policy if exists "Admins manage addon_inventory_recipes" on public.addon_inventory_recipes;
create policy "Admins manage addon_inventory_recipes"
  on public.addon_inventory_recipes for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 7. Explicit Grants
grant select, insert, update, delete on public.inventory_items,
  public.inventory_movements,
  public.product_inventory_recipes,
  public.addon_inventory_recipes
  to authenticated;

grant all on public.inventory_items,
  public.inventory_movements,
  public.product_inventory_recipes,
  public.addon_inventory_recipes
  to service_role;
