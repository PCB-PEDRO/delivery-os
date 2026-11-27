-- =============================================================================
-- Migration 0003: POS (Balcao/Mesa) & Payment Status ("Pagar Depois")
-- Idempotent update to public.orders constraints, columns and indexes.
-- =============================================================================

-- 1. Add new columns if not exists
alter table public.orders
  add column if not exists table_number text,
  add column if not exists payment_status text not null default 'PENDING',
  add column if not exists paid_at timestamptz,
  add column if not exists payment_notes text;

-- 2. Drop existing check constraints on origin, delivery_type, payment_method, payment_status
do $$
declare
  c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.orders'::regclass
      and contype = 'c'
      and (
        pg_get_constraintdef(oid) ~* '\yorigin\y'
        or pg_get_constraintdef(oid) ~* '\ydelivery_type\y'
        or pg_get_constraintdef(oid) ~* '\ypayment_method\y'
        or pg_get_constraintdef(oid) ~* '\ypayment_status\y'
      )
  loop
    execute format('alter table public.orders drop constraint if exists %I', c.conname);
  end loop;
end $$;

-- 3. Re-add named check constraints cleanly
alter table public.orders
  add constraint orders_origin_check
    check (origin in ('OWN_MENU', 'IFOOD', 'COUNTER')),
  add constraint orders_delivery_type_check
    check (delivery_type in ('DELIVERY', 'PICKUP', 'DINE_IN', 'COUNTER', 'TABLE')),
  add constraint orders_payment_method_check
    check (payment_method in ('PIX', 'CARD_ON_DELIVERY', 'CASH', 'PAY_LATER')),
  add constraint orders_payment_status_check
    check (payment_status in ('PAID', 'PENDING', 'PAY_LATER'));

-- 4. Index for fast lookup of open PAY_LATER tabs across all dates
create index if not exists idx_orders_payment_status
  on public.orders (payment_status, created_at desc);
