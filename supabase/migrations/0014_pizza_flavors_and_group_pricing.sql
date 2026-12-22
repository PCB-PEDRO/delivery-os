-- 0014_pizza_flavors_and_group_pricing.sql
-- Idempotent migration for split-flavor products (pizzas / half-and-half):
-- adds pricing_rule to public.addon_groups ('SUM', 'AVERAGE', 'HIGHEST')
-- and description / is_featured to public.addon_items.
-- Preserves all existing RLS policies from 0012_security_hardening_rls.sql.

-- 1) addon_groups.pricing_rule
alter table public.addon_groups
  add column if not exists pricing_rule text not null default 'SUM';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'addon_groups_pricing_rule_check'
      and conrelid = 'public.addon_groups'::regclass
  ) then
    alter table public.addon_groups
      add constraint addon_groups_pricing_rule_check
      check (pricing_rule in ('SUM', 'AVERAGE', 'HIGHEST'));
  end if;
end $$;

-- 2) addon_items.description and addon_items.is_featured
alter table public.addon_items
  add column if not exists description text;

alter table public.addon_items
  add column if not exists is_featured boolean not null default false;

-- 3) Preserve RLS enabled and service_role access
alter table if exists public.addon_groups enable row level security;
alter table if exists public.addon_items enable row level security;

revoke insert, update, delete, truncate on table public.addon_groups from anon;
revoke insert, update, delete, truncate on table public.addon_items from anon;

grant all on table public.addon_groups, public.addon_items to service_role;
