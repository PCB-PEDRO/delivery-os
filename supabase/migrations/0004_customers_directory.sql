-- =============================================================================
-- Migration 0004: Customers Directory (Quick Lookup & Auto-Upsert)
-- Idempotent table, indexes, and RLS policy for public.customers
-- =============================================================================

create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  phone text not null unique,
  full_name text not null,
  neighborhood_id uuid references public.neighborhoods(id) on delete set null,
  street text,
  address_number text,
  complement text,
  reference text,
  notes text,
  orders_count integer not null default 1 check (orders_count >= 0),
  last_order_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_customers_phone
  on public.customers (phone);

create index if not exists idx_customers_full_name
  on public.customers (lower(full_name));

create index if not exists idx_customers_last_order
  on public.customers (last_order_at desc);

alter table public.customers enable row level security;

drop policy if exists "Admins manage customers" on public.customers;
create policy "Admins manage customers"
  on public.customers for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());
