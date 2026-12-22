-- 0015_monthly_summaries_and_retention.sql
-- Idempotent migration for consolidated monthly sales summaries
-- preserving financial history after archiving/purging old orders.

create table if not exists public.monthly_sales_summaries (
  id uuid primary key default gen_random_uuid(),
  year_month text not null unique check (year_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  orders_count integer not null default 0,
  canceled_count integer not null default 0,
  gross_revenue numeric(12,2) not null default 0,
  delivery_fees numeric(12,2) not null default 0,
  discounts_total numeric(12,2) not null default 0,
  net_revenue numeric(12,2) not null default 0,
  average_ticket numeric(12,2) not null default 0,
  payment_breakdown_json jsonb not null default '{}'::jsonb,
  top_products_json jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

create index if not exists idx_monthly_sales_summaries_year_month
  on public.monthly_sales_summaries (year_month desc);

alter table public.monthly_sales_summaries enable row level security;

revoke all on table public.monthly_sales_summaries from anon;
grant all on table public.monthly_sales_summaries to service_role;
grant select, insert, update, delete on table public.monthly_sales_summaries to authenticated;

drop policy if exists "Admins manage monthly_sales_summaries" on public.monthly_sales_summaries;
create policy "Admins manage monthly_sales_summaries"
  on public.monthly_sales_summaries for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());
