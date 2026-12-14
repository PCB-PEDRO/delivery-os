-- =============================================================================
-- Migration 0007: Attendant Read Access on Menu & Coupons
-- Idempotent RLS update granting SELECT to public.is_staff() on categories,
-- products, addon_groups, addon_items, and coupons while keeping DB writes on is_admin().
-- =============================================================================

-- 1. Categories: allow staff (ADMIN + ATTENDANT) to read all categories (active & inactive)
drop policy if exists "Public can read active categories" on public.categories;
create policy "Public can read active categories"
  on public.categories for select
  to anon, authenticated
  using (active = true or public.is_staff());

-- 2. Products: allow staff to read all products (available & paused)
drop policy if exists "Public can read available products" on public.products;
create policy "Public can read available products"
  on public.products for select
  to anon, authenticated
  using (available = true or public.is_staff());

-- 3. Addon Groups: public & staff read
drop policy if exists "Public can read addon_groups" on public.addon_groups;
create policy "Public can read addon_groups"
  on public.addon_groups for select
  to anon, authenticated
  using (true);

-- 4. Addon Items: allow staff to read all addon items (available & paused)
drop policy if exists "Public can read available addon_items" on public.addon_items;
create policy "Public can read available addon_items"
  on public.addon_items for select
  to anon, authenticated
  using (available = true or public.is_staff());

-- 5. Coupons: allow staff to read all coupons (active & inactive)
drop policy if exists "Public can read active coupons" on public.coupons;
create policy "Public can read active coupons"
  on public.coupons for select
  to anon, authenticated
  using (active = true or public.is_staff());

-- 6. Explicit grants (SELECT for authenticated; ALL for service_role)
grant select on public.categories,
  public.products,
  public.addon_groups,
  public.addon_items,
  public.coupons
  to authenticated;

grant all on public.categories,
  public.products,
  public.addon_groups,
  public.addon_items,
  public.coupons
  to service_role;
