-- =============================================================================
-- Migration 0005: Cash Register (Open/Close/Movements) & Sales Linkage
-- Idempotent migration for cash_registers, cash_register_movements, and orders.cash_register_id
-- =============================================================================

-- 1. Cash Registers table
create table if not exists public.cash_registers (
  id uuid primary key default gen_random_uuid(),
  status text not null check (status in ('OPEN', 'CLOSED')),
  opened_by uuid references public.profiles(id) on delete set null,
  opened_at timestamptz not null default now(),
  opening_balance numeric(10, 2) not null default 0 check (opening_balance >= 0),
  closed_by uuid references public.profiles(id) on delete set null,
  closed_at timestamptz,
  expected_cash numeric(10, 2),
  counted_cash numeric(10, 2),
  cash_difference numeric(10, 2),
  summary_json jsonb,
  notes text
);

-- Enforce at most ONE OPEN cash register at a time
create unique index if not exists idx_cash_registers_single_open
  on public.cash_registers ((true))
  where status = 'OPEN';

create index if not exists idx_cash_registers_opened_at
  on public.cash_registers (opened_at desc);

-- 2. Cash Register Movements (Suprimento / Sangria)
create table if not exists public.cash_register_movements (
  id uuid primary key default gen_random_uuid(),
  cash_register_id uuid not null references public.cash_registers(id) on delete cascade,
  type text not null check (type in ('SUPPLY', 'WITHDRAWAL')),
  amount numeric(10, 2) not null check (amount > 0),
  reason text not null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_cash_movements_register_created
  on public.cash_register_movements (cash_register_id, created_at desc);

-- 3. Link orders to cash_register_id
alter table public.orders
  add column if not exists cash_register_id uuid references public.cash_registers(id) on delete set null;

create index if not exists idx_orders_cash_register
  on public.orders (cash_register_id);

-- 4. Enable RLS restricted to ADMIN
alter table public.cash_registers enable row level security;
alter table public.cash_register_movements enable row level security;

drop policy if exists "Admins manage cash_registers" on public.cash_registers;
create policy "Admins manage cash_registers"
  on public.cash_registers for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Admins manage cash_register_movements" on public.cash_register_movements;
create policy "Admins manage cash_register_movements"
  on public.cash_register_movements for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());
