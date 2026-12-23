-- Loccit. Every table is private: the browser never queries Postgres directly.
-- Pages read through the server, and live progress arrives over a Realtime broadcast.

create table public.papers (
  id bigint generated always as identity primary key,
  key text not null unique,                 -- "arxiv:1706.03762", "doi:10...." or "title:..."
  found boolean not null,
  resolved jsonb,
  access text check (access in ('full', 'abstract', 'none')),
  url text,
  sections jsonb not null default '[]',
  fetched_at timestamptz not null default now()
);

create table public.checks (
  id uuid primary key default gen_random_uuid(),   -- doubles as the private share link
  user_id uuid references auth.users (id) on delete cascade,
  title text not null,
  kind text not null check (kind in ('arxiv', 'pasted', 'example')),
  arxiv_id text,
  blocks jsonb not null,
  refs jsonb not null,
  total integer not null default 0,
  truncated boolean not null default false,
  created_at timestamptz not null default now()
);
create index checks_user_idx on public.checks (user_id, created_at desc) where user_id is not null;
create index checks_created_idx on public.checks (created_at);

-- One row per claim and source. This table is also the work queue.
create table public.citations (
  id bigint generated always as identity primary key,
  check_id uuid not null references public.checks (id) on delete cascade,
  claim_id text not null,
  ref_key text not null,
  position integer not null,
  claim text not null,
  focus text not null,
  state text not null default 'queued' check (state in ('queued', 'working', 'done')),
  attempts smallint not null default 0,
  locked_at timestamptz,
  verdict text check (verdict in ('supported', 'partly', 'contradicted', 'not_in_source', 'cant_tell', 'not_found')),
  confidence real,
  reason text,
  passage jsonb,
  decided_by text check (decided_by in ('model', 'agent', 'rule')),
  source jsonb,                             -- title, year, url and how much was open to read
  finished_at timestamptz,
  unique (check_id, claim_id, ref_key),
  check (state <> 'done' or verdict is not null)
);
create index citations_open_idx on public.citations (check_id, position) where state <> 'done';

create table public.feedback (
  id bigint generated always as identity primary key,
  citation_id bigint not null references public.citations (id) on delete cascade,
  expected text check (expected in ('supported', 'partly', 'contradicted', 'not_in_source', 'cant_tell', 'not_found')),
  note text check (length(note) <= 1000),
  created_at timestamptz not null default now()
);
create index feedback_citation_idx on public.feedback (citation_id);

create table public.usage (
  day date not null default current_date,
  who text not null,                        -- a daily salted hash, never an address
  kind text not null,
  count integer not null default 0,
  primary key (day, who, kind)
);

alter table public.papers enable row level security;
alter table public.checks enable row level security;
alter table public.citations enable row level security;
alter table public.feedback enable row level security;
alter table public.usage enable row level security;
revoke all on public.papers, public.checks, public.citations, public.feedback, public.usage from anon, authenticated;
grant select, insert, update, delete on public.papers, public.checks, public.citations, public.feedback, public.usage to service_role;

-- Takes the next few jobs. Workers never block each other, and a job whose worker died
-- is picked up again after three minutes.
create function public.take_jobs(p_check uuid, p_n integer)
returns setof public.citations language sql security invoker set search_path = '' as $$
  update public.citations c
  set state = 'working', attempts = c.attempts + 1, locked_at = now()
  where c.id in (
    select id from public.citations
    where check_id = p_check
      and (state = 'queued' or (state = 'working' and locked_at < now() - interval '3 minutes'))
    order by position
    limit p_n
    for update skip locked
  )
  returning c.*;
$$;

-- Counts one use and says whether it was within the limit, in a single step.
create function public.spend(p_who text, p_kind text, p_limit integer)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  if p_limit <= 0 then return false; end if;
  insert into public.usage as u (who, kind, count) values (p_who, p_kind, 1)
  on conflict (day, who, kind) do update set count = u.count + 1 where u.count < p_limit;
  return found;
end;
$$;

revoke execute on function public.take_jobs(uuid, integer), public.spend(text, text, integer) from public, anon, authenticated;
grant execute on function public.take_jobs(uuid, integer), public.spend(text, text, integer) to service_role;
