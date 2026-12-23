-- Shared between Vercel functions and the simulator. Never store user input,
-- prompts, credentials or provider error bodies here.
create table ai_calls (
  id bigserial primary key,
  model text not null,
  task text not null,
  started timestamptz not null default clock_timestamp(),
  result text not null default 'pending',
  elapsed_ms integer,
  retry_after timestamptz
);
create index ai_recent on ai_calls(model, started desc);
create table ai_phrases (
  model text not null,
  outcome text not null,
  phrases text[] not null,
  generated timestamptz not null default clock_timestamp(),
  primary key(model, outcome)
);
create table ai_audience (
  match text primary key references matches on delete cascade,
  seen timestamptz not null default clock_timestamp()
);
