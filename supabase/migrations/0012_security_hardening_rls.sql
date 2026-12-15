-- 0012_security_hardening_rls.sql
-- Idempotent security hardening: ensure RLS on all public tables, revoke anon access from private tables,
-- revoke write access from anon on public catalog/config tables, and grant service_role access.

-- 1) Ensure Row Level Security is enabled on EVERY public table
alter table if exists public.profiles enable row level security;
alter table if exists public.store_settings enable row level security;
alter table if exists public.coupons enable row level security;
alter table if exists public.neighborhoods enable row level security;
alter table if exists public.categories enable row level security;
alter table if exists public.products enable row level security;
alter table if exists public.addon_groups enable row level security;
alter table if exists public.addon_items enable row level security;
alter table if exists public.orders enable row level security;
alter table if exists public.order_items enable row level security;
alter table if exists public.courier_locations enable row level security;
alter table if exists public.customers enable row level security;
alter table if exists public.cash_registers enable row level security;
alter table if exists public.cash_register_movements enable row level security;
alter table if exists public.inventory_items enable row level security;
alter table if exists public.inventory_movements enable row level security;
alter table if exists public.product_inventory_recipes enable row level security;
alter table if exists public.addon_inventory_recipes enable row level security;
alter table if exists public.order_live_locations enable row level security;

-- 2) Revoke ALL privileges from anon on private / operational / financial tables
revoke all on table public.profiles from anon;
revoke all on table public.orders from anon;
revoke all on table public.order_items from anon;
revoke all on table public.courier_locations from anon;
revoke all on table public.customers from anon;
revoke all on table public.cash_registers from anon;
revoke all on table public.cash_register_movements from anon;
revoke all on table public.inventory_items from anon;
revoke all on table public.inventory_movements from anon;
revoke all on table public.product_inventory_recipes from anon;
revoke all on table public.addon_inventory_recipes from anon;
revoke all on table public.order_live_locations from anon;

-- 3) Revoke write/truncate privileges from anon on public read tables
revoke insert, update, delete, truncate on table public.store_settings from anon;
revoke insert, update, delete, truncate on table public.coupons from anon;
revoke insert, update, delete, truncate on table public.neighborhoods from anon;
revoke insert, update, delete, truncate on table public.categories from anon;
revoke insert, update, delete, truncate on table public.products from anon;
revoke insert, update, delete, truncate on table public.addon_groups from anon;
revoke insert, update, delete, truncate on table public.addon_items from anon;

-- 4) Ensure service_role retains full access for server-side admin/checkout operations
grant all on table
  public.profiles,
  public.store_settings,
  public.coupons,
  public.neighborhoods,
  public.categories,
  public.products,
  public.addon_groups,
  public.addon_items,
  public.orders,
  public.order_items,
  public.courier_locations,
  public.customers,
  public.cash_registers,
  public.cash_register_movements,
  public.inventory_items,
  public.inventory_movements,
  public.product_inventory_recipes,
  public.addon_inventory_recipes,
  public.order_live_locations
to service_role;
