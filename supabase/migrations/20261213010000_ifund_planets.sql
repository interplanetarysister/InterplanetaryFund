-- Planets: points-only upvotes, lifetime rank, leaderboard, featuring.
-- No cash value, no cash-out, no split. Purchase crediting is service-role
-- only and must be called solely after verified provider payment evidence;
-- there is no client-callable way to mint planets.
create table if not exists public.ifund_planet_wallets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  balance integer not null default 0 check (balance >= 0),
  lifetime_received bigint not null default 0 check (lifetime_received >= 0),
  lifetime_given bigint not null default 0 check (lifetime_given >= 0),
  updated_at timestamptz not null default now()
);
create table if not exists public.ifund_planet_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('purchase','upvote_spend','upvote_received','featured_spend')),
  planets integer not null check (planets <> 0),
  target_type text check (target_type in ('post','campaign','story','thread')),
  target_id text check (target_id is null or length(target_id) between 1 and 160),
  counterparty_id uuid references auth.users(id) on delete set null,
  provider_ref text check (provider_ref is null or length(provider_ref) between 1 and 200),
  idempotency_key text check (idempotency_key is null or length(idempotency_key) between 8 and 120),
  created_at timestamptz not null default now()
);
create unique index if not exists ifund_planet_ledger_idem_idx
  on public.ifund_planet_ledger(user_id, idempotency_key) where idempotency_key is not null;
create unique index if not exists ifund_planet_ledger_provider_idx
  on public.ifund_planet_ledger(provider_ref) where provider_ref is not null;
create table if not exists public.ifund_planet_upvotes (
  id uuid primary key default gen_random_uuid(),
  giver_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid references auth.users(id) on delete set null,
  target_type text not null check (target_type in ('post','campaign','story','thread')),
  target_id text not null check (length(target_id) between 1 and 160),
  planets integer not null check (planets between 1 and 10000),
  created_at timestamptz not null default now()
);
create index if not exists ifund_planet_upvotes_target_idx
  on public.ifund_planet_upvotes(target_type, target_id);
create index if not exists ifund_planet_upvotes_recipient_idx
  on public.ifund_planet_upvotes(recipient_id, created_at desc);
create index if not exists ifund_planet_upvotes_giver_idx
  on public.ifund_planet_upvotes(giver_id, created_at desc);
create table if not exists public.ifund_planet_featured (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  target_type text not null check (target_type in ('post','campaign')),
  target_id text not null check (length(target_id) between 1 and 160),
  planets_spent integer not null check (planets_spent >= 10),
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index if not exists ifund_planet_featured_active_idx
  on public.ifund_planet_featured(ends_at desc);
alter table public.ifund_planet_wallets enable row level security;
alter table public.ifund_planet_ledger enable row level security;
alter table public.ifund_planet_upvotes enable row level security;
alter table public.ifund_planet_featured enable row level security;
revoke all on public.ifund_planet_wallets, public.ifund_planet_ledger,
  public.ifund_planet_upvotes, public.ifund_planet_featured
  from public, anon, authenticated;

create or replace function public.ifund_planet_ensure_wallet(p_user uuid)
returns void language sql security definer set search_path = '' as $$
  insert into public.ifund_planet_wallets(user_id) values (p_user)
  on conflict (user_id) do nothing
$$;
revoke all on function public.ifund_planet_ensure_wallet(uuid) from public, anon, authenticated;

create or replace function public.ifund_planet_wallet()
returns table(balance integer, lifetime_received bigint, lifetime_given bigint)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if auth.uid() is null then raise exception 'Sign in required' using errcode='42501'; end if;
  perform public.ifund_planet_ensure_wallet(auth.uid());
  return query select w.balance, w.lifetime_received, w.lifetime_given
    from public.ifund_planet_wallets w where w.user_id = auth.uid();
end $$;

-- Resolve the recipient server-side; never trust a client-supplied recipient.
create or replace function public.ifund_planet_resolve_recipient(p_type text, p_target text)
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v_id uuid; v_owner uuid;
begin
  if p_type = 'post' then
    begin v_id := replace(p_target, 'post-', '')::uuid; exception when others then return null; end;
    select author_id into v_owner from public.ifund_posts where id = v_id;
  elsif p_type = 'campaign' then
    begin v_id := replace(p_target, 'campaign-', '')::uuid; exception when others then return null; end;
    select owner_id into v_owner from public.ifund_campaigns where id = v_id and status = 'active';
  elsif p_type = 'thread' then
    begin v_id := p_target::uuid; exception when others then return null; end;
    select author_id into v_owner from public.ifund_social_replies where id = v_id;
  elsif p_type = 'story' then
    select e.owner_auth_user_id into v_owner
      from public.ifund_blog_entries e
      join public.ifund_blogs b on b.id = e.blog_id
      where e.id = p_target and e.status = 'published' and b.status = 'active';
  end if;
  return v_owner;
end $$;
revoke all on function public.ifund_planet_resolve_recipient(text, text) from public, anon, authenticated;

create or replace function public.ifund_planet_upvote(
  p_target_type text, p_target_id text, p_amount integer, p_idempotency_key text)
returns table(balance integer, target_planets bigint, recipient_lifetime bigint)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v_recipient uuid; v_balance integer; v_existing integer;
begin
  if not public.ifund_social_member_ok() then
    raise exception 'Active verified member required' using errcode='42501'; end if;
  if p_target_type not in ('post','campaign','story','thread')
     or length(coalesce(p_target_id,'')) not between 1 and 160
     or p_amount is null or p_amount not between 1 and 10000
     or length(coalesce(p_idempotency_key,'')) not between 8 and 120 then
    raise exception 'Invalid planet upvote' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 9131));
  select count(*) into v_existing from public.ifund_planet_ledger
    where user_id = auth.uid() and idempotency_key = p_idempotency_key;
  perform public.ifund_planet_ensure_wallet(auth.uid());
  if v_existing = 0 then
    select w.balance into v_balance from public.ifund_planet_wallets w
      where w.user_id = auth.uid() for update;
    if v_balance < p_amount then
      raise exception 'Not enough planets' using errcode='22023',
        detail = 'top_up:' || (p_amount - v_balance)::text; end if;
    v_recipient := public.ifund_planet_resolve_recipient(p_target_type, p_target_id);
    if v_recipient is null then
      raise exception 'Content unavailable' using errcode='22023'; end if;
    update public.ifund_planet_wallets w
      set balance = w.balance - p_amount, lifetime_given = w.lifetime_given + p_amount,
          updated_at = now()
      where user_id = auth.uid();
    insert into public.ifund_planet_ledger(user_id, kind, planets, target_type, target_id, counterparty_id, idempotency_key)
      values (auth.uid(), 'upvote_spend', -p_amount, p_target_type, p_target_id, v_recipient, p_idempotency_key);
    insert into public.ifund_planet_upvotes(giver_id, recipient_id, target_type, target_id, planets)
      values (auth.uid(), v_recipient, p_target_type, p_target_id, p_amount);
    if v_recipient is not null then
      perform public.ifund_planet_ensure_wallet(v_recipient);
      -- Self-upvote burns the spendable planets (boost only); others receive
      -- spendable planets. Lifetime received grows either way and never drops.
      update public.ifund_planet_wallets w
        set balance = w.balance + case when v_recipient = auth.uid() then 0 else p_amount end,
            lifetime_received = w.lifetime_received + p_amount, updated_at = now()
        where user_id = v_recipient;
      insert into public.ifund_planet_ledger(user_id, kind, planets, target_type, target_id, counterparty_id)
        values (v_recipient, 'upvote_received', p_amount, p_target_type, p_target_id, auth.uid());
    end if;
  end if;
  return query select
    (select w.balance from public.ifund_planet_wallets w where w.user_id = auth.uid()),
    (select coalesce(sum(u.planets),0) from public.ifund_planet_upvotes u
      where u.target_type = p_target_type and u.target_id = p_target_id),
    (select w.lifetime_received from public.ifund_planet_wallets w
      where w.user_id = public.ifund_planet_resolve_recipient(p_target_type, p_target_id));
end $$;

create or replace function public.ifund_planet_counts(p_targets jsonb)
returns table(target_type text, target_id text, planets bigint)
language sql stable security definer set search_path = '' as $$
  select t->>'type', t->>'id', coalesce(sum(u.planets), 0)
  from jsonb_array_elements(case when jsonb_typeof(p_targets) = 'array'
        then p_targets else '[]'::jsonb end) t
  left join public.ifund_planet_upvotes u
    on u.target_type = t->>'type' and u.target_id = t->>'id'
  where t->>'type' in ('post','campaign','story','thread')
    and length(coalesce(t->>'id','')) between 1 and 160
  group by t->>'type', t->>'id'
  limit 200
$$;

create or replace function public.ifund_planet_leaderboard(p_period text, p_kind text)
returns table(member_id uuid, display_name text, handle text, planets bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_since timestamptz;
begin
  if p_period not in ('lifetime','monthly','weekly') or p_kind not in ('creators','gifters') then
    raise exception 'Invalid leaderboard' using errcode='22023'; end if;
  v_since := case p_period when 'weekly' then now() - interval '7 days'
                           when 'monthly' then now() - interval '30 days' end;
  if p_period = 'lifetime' then
    return query
      select case when p.public_profile_enabled and p.account_status='active'
                  and not p.account_deletion_pending then w.user_id end,
        case when p.public_profile_enabled and p.account_status='active'
                  and not p.account_deletion_pending
             then coalesce(nullif(p.display_name,''), 'IFund member')
             else 'IFund member' end,
        case when p.public_profile_enabled and p.account_status='active'
                  and not p.account_deletion_pending then p.handle end,
        case when p_kind = 'creators' then w.lifetime_received else w.lifetime_given end
      from public.ifund_planet_wallets w
      left join public.ifund_profiles p on p.id = w.user_id
      where (case when p_kind='creators' then w.lifetime_received else w.lifetime_given end) > 0
      order by 4 desc limit 25;
  else
    return query
      select case when p.public_profile_enabled and p.account_status='active'
                  and not p.account_deletion_pending then u.member_id end,
        case when p.public_profile_enabled and p.account_status='active'
                  and not p.account_deletion_pending
             then coalesce(nullif(p.display_name,''), 'IFund member')
             else 'IFund member' end,
        case when p.public_profile_enabled and p.account_status='active'
                  and not p.account_deletion_pending then p.handle end,
        sum(u.planets)::bigint
      from (select case when p_kind='creators' then recipient_id else giver_id end as member_id,
                   planets from public.ifund_planet_upvotes
             where created_at >= v_since) u
      left join public.ifund_profiles p on p.id = u.member_id
      where u.member_id is not null
      group by u.member_id, p.display_name, p.handle,
               p.public_profile_enabled, p.account_status, p.account_deletion_pending
      order by 4 desc limit 25;
  end if;
end $$;

create or replace function public.ifund_planet_feature(
  p_target_type text, p_target_id text, p_amount integer, p_idempotency_key text)
returns table(balance integer, ends_at timestamptz)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v_owner uuid; v_balance integer; v_ends timestamptz; v_existing timestamptz;
begin
  if not public.ifund_social_member_ok() then
    raise exception 'Active verified member required' using errcode='42501'; end if;
  if p_target_type not in ('post','campaign') or p_amount is null
     or p_amount < 10 or p_amount > 10000 or p_amount % 10 <> 0
     or length(coalesce(p_idempotency_key,'')) not between 8 and 120 then
    raise exception 'Featured costs 10 planets per 24 hours' using errcode='22023'; end if;
  v_owner := public.ifund_planet_resolve_recipient(p_target_type, p_target_id);
  if v_owner is null or v_owner <> auth.uid() then
    raise exception 'Only your own post or campaign can be featured' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 9131));
  select f.ends_at into v_existing from public.ifund_planet_featured f
    join public.ifund_planet_ledger l
      on l.user_id = f.owner_id and l.kind = 'featured_spend'
     and l.target_type = f.target_type and l.target_id = f.target_id
    where f.owner_id = auth.uid() and l.idempotency_key = p_idempotency_key
    order by f.created_at desc limit 1;
  perform public.ifund_planet_ensure_wallet(auth.uid());
  if v_existing is null then
    select w.balance into v_balance from public.ifund_planet_wallets w
      where w.user_id = auth.uid() for update;
    if v_balance < p_amount then
      raise exception 'Not enough planets' using errcode='22023',
        detail = 'top_up:' || (p_amount - v_balance)::text; end if;
    v_ends := now() + make_interval(hours => (p_amount / 10) * 24);
    update public.ifund_planet_wallets w set balance = w.balance - p_amount, updated_at = now()
      where user_id = auth.uid();
    insert into public.ifund_planet_ledger(user_id, kind, planets, target_type, target_id, idempotency_key)
      values (auth.uid(), 'featured_spend', -p_amount, p_target_type, p_target_id, p_idempotency_key);
    insert into public.ifund_planet_featured(owner_id, target_type, target_id, planets_spent, ends_at)
      values (auth.uid(), p_target_type, p_target_id, p_amount, v_ends);
  else
    v_ends := v_existing;
  end if;
  return query select
    (select w.balance from public.ifund_planet_wallets w where w.user_id = auth.uid()), v_ends;
end $$;

create or replace function public.ifund_planet_featured_active()
returns table(target_type text, target_id text, ends_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select target_type, target_id, max(ends_at) from public.ifund_planet_featured
  where ends_at > now() group by target_type, target_id
  order by max(ends_at) desc limit 25
$$;

-- Verified-payment crediting only. Revoked from every client role; a trusted
-- backend (service role) calls this after provider evidence is reconciled.
-- provider_ref uniqueness makes webhook retries idempotent.
create or replace function public.ifund_planet_credit_purchase(
  p_user uuid, p_planets integer, p_provider_ref text)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_balance integer;
begin
  if p_user is null or p_planets is null or p_planets not between 1 and 10000
     or length(coalesce(p_provider_ref,'')) not between 1 and 200 then
    raise exception 'Invalid planet purchase credit' using errcode='22023'; end if;
  perform public.ifund_planet_ensure_wallet(p_user);
  insert into public.ifund_planet_ledger(user_id, kind, planets, provider_ref)
    values (p_user, 'purchase', p_planets, p_provider_ref)
    on conflict (provider_ref) where provider_ref is not null do nothing;
  if found then
    update public.ifund_planet_wallets
      set balance = balance + p_planets, updated_at = now() where user_id = p_user;
  end if;
  select balance into v_balance from public.ifund_planet_wallets where user_id = p_user;
  return v_balance;
end $$;
revoke all on function public.ifund_planet_credit_purchase(uuid, integer, text)
  from public, anon, authenticated;

revoke all on function public.ifund_planet_wallet() from public, anon;
revoke all on function public.ifund_planet_upvote(text, text, integer, text) from public, anon;
revoke all on function public.ifund_planet_feature(text, text, integer, text) from public, anon;
grant execute on function public.ifund_planet_wallet() to authenticated;
grant execute on function public.ifund_planet_upvote(text, text, integer, text) to authenticated;
grant execute on function public.ifund_planet_feature(text, text, integer, text) to authenticated;
grant execute on function public.ifund_planet_counts(jsonb) to anon, authenticated;
grant execute on function public.ifund_planet_leaderboard(text, text) to anon, authenticated;
grant execute on function public.ifund_planet_featured_active() to anon, authenticated;
