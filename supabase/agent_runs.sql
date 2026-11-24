-- ============================================================
-- CreatorOS Agents (M1) — agent runs + steps
-- Run this in the Supabase SQL Editor, in the SAME project as the
-- `campaigns` table from the CreatorOS README. It does not touch
-- the campaigns table.
--
-- agent_runs  — one row per pipeline run
-- agent_steps — one row per agent step, linked to its run
-- ============================================================

create table if not exists public.agent_runs (
  id uuid primary key default gen_random_uuid(),
  -- Null for guest runs (M1 has no auth on the pipeline). M2 attaches
  -- the signed-in user's id so the timeline UI can read their runs.
  user_id uuid references auth.users (id) on delete set null,
  topic text not null,
  platform text not null,
  audience text,
  goal text,
  tone text,
  status text not null default 'running'
    check (status in ('running', 'completed', 'paused')),
  total_latency_seconds numeric,
  total_cost_estimate_usd numeric,
  total_prompt_tokens integer,
  total_completion_tokens integer,
  -- Set when a run pauses: "<agent>: <error message>".
  error text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create table if not exists public.agent_steps (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.agent_runs (id) on delete cascade,
  step_order integer not null,
  agent text not null
    check (agent in ('research', 'writer', 'designer', 'scheduler')),
  input jsonb not null default '{}'::jsonb,
  output jsonb,
  -- M1 uses completed / failed. M2 adds approved / edited / retried
  -- when the approval UX lands.
  status text not null default 'completed'
    check (status in ('completed', 'failed', 'approved', 'edited', 'retried')),
  latency_seconds numeric,
  prompt_tokens integer,
  completion_tokens integer,
  cost_estimate_usd numeric,
  error text,
  created_at timestamptz not null default now(),
  unique (run_id, step_order)
);

create index if not exists agent_steps_run_id_idx
  on public.agent_steps (run_id);

-- Row-level security.
-- The server writes with the SERVICE-ROLE key, which bypasses RLS —
-- that is why the service-role key must stay server-only.
-- Users can read their own runs and steps (the M2 timeline UI reads
-- through the anon key). Guest runs (user_id null) are not readable
-- through the anon key; the API returns their trace in the response.
alter table public.agent_runs enable row level security;
alter table public.agent_steps enable row level security;

create policy "Users can view their own agent runs"
  on public.agent_runs for select
  using (auth.uid() = user_id);

create policy "Users can view steps of their own runs"
  on public.agent_steps for select
  using (
    exists (
      select 1 from public.agent_runs r
      where r.id = agent_steps.run_id
        and r.user_id = auth.uid()
    )
  );
