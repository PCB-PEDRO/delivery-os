-- =============================================================================
-- Migration 0008: READY Order Status, Order created_by & order_items.added_at
-- Idempotent migration supporting waiter flow (/garcom) and incremental item appends.
-- =============================================================================

-- 1. Update public.orders.status CHECK constraint to include 'READY'
do $$
declare
  c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.orders'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ~* '\ystatus\y'
  loop
    execute format('alter table public.orders drop constraint if exists %I', c.conname);
  end loop;
end $$;

alter table public.orders
  add constraint orders_status_check
  check (status in ('PENDING', 'PREPARING', 'READY', 'DISPATCHED', 'CONCLUDED', 'CANCELLED'));

-- 2. Add created_by (operator/waiter profile id) on orders & added_at on order_items
alter table public.orders
  add column if not exists created_by uuid references public.profiles(id) on delete set null;

alter table public.order_items
  add column if not exists added_at timestamptz not null default now();

-- 3. Indexes for waiter queries and chronological item batches
create index if not exists idx_orders_created_by
  on public.orders (created_by, created_at desc);

create index if not exists idx_order_items_order_added
  on public.order_items (order_id, added_at asc);

-- 4. Ensure explicit privileges remain compatible with RLS (public.is_staff())
grant select, insert, update on public.orders to authenticated;
grant select, insert, update, delete on public.order_items to authenticated;
grant all on public.orders, public.order_items to service_role;
