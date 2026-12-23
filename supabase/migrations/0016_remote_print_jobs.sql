-- =============================================================================
-- Migration 0016: Remote Print Jobs Queue (Waiter Mobile -> KDS Thermal 80mm)
-- Idempotent migration creating public.print_jobs, indexes, strict RLS
-- (aligned with 0012_security_hardening_rls.sql), and Realtime publication.
-- =============================================================================

create table if not exists public.print_jobs (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  receipt_type text not null check (receipt_type in ('kitchen', 'customer', 'both')),
  status text not null default 'PENDING' check (status in ('PENDING', 'PRINTED', 'FAILED')),
  requested_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  printed_at timestamptz
);

create index if not exists print_jobs_status_created_at_idx
  on public.print_jobs (status, created_at desc);

create index if not exists print_jobs_order_dedup_idx
  on public.print_jobs (order_id, receipt_type, created_at desc)
  where status = 'PENDING';

-- Row Level Security: zero anon access; authenticated active staff (ADMIN/ATTENDANT) only
alter table public.print_jobs enable row level security;

revoke all on table public.print_jobs from anon;

drop policy if exists "Staff manage print_jobs" on public.print_jobs;
create policy "Staff manage print_jobs"
  on public.print_jobs for all
  to authenticated
  using (public.is_staff())
  with check (public.is_staff());

grant select, insert, update, delete on table public.print_jobs to authenticated;
grant all on table public.print_jobs to service_role;

-- Enable Supabase Realtime for instant KDS pickup (idempotent)
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'print_jobs'
    ) then
      alter publication supabase_realtime add table public.print_jobs;
    end if;
  end if;
end $$;
