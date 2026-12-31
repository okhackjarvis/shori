-- 「ここ直してほしい」の投稿と、採用されたときの無料1か月（何度実行しても大丈夫）。本人は自分の分だけ読める。
-- 採用するとき：Table Editor で suggestions の status を adopted にする（見送りは declined）
create table if not exists public.suggestions (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  body text not null check (length(btrim(body)) between 1 and 500),
  status text not null default 'new' check (status in ('new', 'adopted', 'declined')),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create index if not exists suggestions_user on public.suggestions (user_id, created_at desc);
create table if not exists public.free_months (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  suggestion_id bigint not null unique references public.suggestions (id) on delete cascade,
  months int not null default 1,
  granted_at timestamptz not null default now(),
  used_at timestamptz
);
create index if not exists free_months_user on public.free_months (user_id);

-- 本人が書けるのは本文だけ（status や無料の月は書けない）
revoke all on table public.suggestions, public.free_months from public, anon, authenticated;
grant select on table public.suggestions, public.free_months to authenticated;
grant insert (body) on table public.suggestions to authenticated;

alter table public.suggestions enable row level security;
alter table public.suggestions force row level security;
alter table public.free_months enable row level security;
alter table public.free_months force row level security;
drop policy if exists "read own suggestions" on public.suggestions;
create policy "read own suggestions" on public.suggestions for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "send own suggestions" on public.suggestions;
create policy "send own suggestions" on public.suggestions for insert to authenticated with check ((select auth.uid()) = user_id and status = 'new');
drop policy if exists "read own free months" on public.free_months;
create policy "read own free months" on public.free_months for select to authenticated using ((select auth.uid()) = user_id);

-- 1人1日5件まで
create or replace function public.limit_suggestions() returns trigger language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.suggestions s where s.user_id = new.user_id and s.created_at > now() - interval '1 day') >= 5 then
    raise exception 'too many suggestions';
  end if;
  return new;
end; $$;
drop trigger if exists limit_suggestions on public.suggestions;
create trigger limit_suggestions before insert on public.suggestions for each row execute function public.limit_suggestions();

-- adopted にすると、無料1か月を1回だけ付ける。取り消したら、まだ使っていない分を外す
create or replace function public.decide_suggestion() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'adopted' then
    insert into public.free_months (user_id, suggestion_id) values (new.user_id, new.id) on conflict (suggestion_id) do nothing;
  else
    delete from public.free_months where suggestion_id = new.id and used_at is null;
  end if;
  update public.suggestions set decided_at = case when new.status = 'new' then null else now() end where id = new.id;
  return null;
end; $$;
drop trigger if exists decide_suggestion on public.suggestions;
create trigger decide_suggestion after update of status on public.suggestions for each row when (old.status is distinct from new.status) execute function public.decide_suggestion();
revoke all on function public.limit_suggestions(), public.decide_suggestion() from public, anon, authenticated;
