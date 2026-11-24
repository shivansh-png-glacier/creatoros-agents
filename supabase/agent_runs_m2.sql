-- ============================================================
-- CreatorOS Agents (M2) — guided-run statuses + edit flags
-- Run this in the Supabase SQL Editor AFTER supabase/agent_runs.sql
-- (the M1 tables). It only widens two status checks and adds two
-- columns — it does not touch any existing rows or the campaigns
-- table.
--
-- Why it is needed: the guided flow (M2) marks runs
-- 'awaiting_approval' while they wait for the human, and steps
-- 'pending' / 'running' / 'awaiting_approval' / 'approved' /
-- 'edited' as they move through the approval flow. The M1 checks
-- only allowed the M1 values, so without this migration those
-- saves fail (logged loudly on the server, never fatal — the
-- guided flow still works in memory and returns the full trace).
-- ============================================================

-- Runs can now wait for approval between steps.
alter table public.agent_runs drop constraint if exists agent_runs_status_check;
alter table public.agent_runs add constraint agent_runs_status_check
  check (status in ('running', 'awaiting_approval', 'completed', 'paused'));

-- Steps gain the guided-flow statuses. 'approved' and 'edited'
-- were already allowed in M1 (reserved for the approval UX).
alter table public.agent_steps drop constraint if exists agent_steps_status_check;
alter table public.agent_steps add constraint agent_steps_status_check
  check (status in (
    'pending', 'running', 'awaiting_approval',
    'completed', 'failed', 'approved', 'edited', 'retried'
  ));

-- edited: true when the human replaced the step's output. The
-- status alone is not enough — an edited step that later gets
-- approved would otherwise lose the fact that it was edited.
alter table public.agent_steps
  add column if not exists edited boolean not null default false;

-- retry_count: how many times the step was re-run (Retry button).
alter table public.agent_steps
  add column if not exists retry_count integer not null default 0;
