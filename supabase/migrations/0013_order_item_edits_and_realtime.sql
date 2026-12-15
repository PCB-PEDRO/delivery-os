-- =============================================================================
-- Migration 0013: Order Item Edits Tracking & Realtime for order_items
-- Idempotent migration adding updated_at columns and enabling Realtime events
-- for public.order_items (additions & item edits on KDS).
-- =============================================================================

alter table public.orders
  add column if not exists updated_at timestamptz not null default now();

alter table public.order_items
  add column if not exists updated_at timestamptz not null default now();

-- Enable Supabase Realtime for order_items (safe if publication already exists)
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'order_items'
    ) then
      alter publication supabase_realtime add table public.order_items;
    end if;
  end if;
end $$;

grant select, insert, update on public.orders, public.order_items to authenticated;
grant all on public.orders, public.order_items to service_role;
