-- XAUUSD トレード支援アプリ：データベース設計（Supabase / PostgreSQL）
-- 時刻はすべてUTC(timestamptz)で保存し、表示するときに日本時間へ変換する。
-- 利用者が書き込むテーブルは、行レベルセキュリティ(RLS)で本人だけが読み書きできる。

-- 1. 設定 ------------------------------------------------------------
create table settings (
  user_id uuid primary key references auth.users on delete cascade,
  trade_style text not null default 'day' check (trade_style in ('scalp','day','swing')),
  account_currency text not null default 'JPY' check (account_currency in ('JPY','USD')),
  initial_balance numeric(16,2) not null default 10000 check (initial_balance > 0),
  contract_size numeric(12,4) not null default 1 check (contract_size > 0),
  min_lot numeric(8,4) not null default 0.1 check (min_lot > 0),
  -- 初期値はマイクロ口座(1ロット=1オンス)。スタンダード口座は 100 と 0.01
  risk_pct numeric(5,2) not null default 1 check (risk_pct > 0 and risk_pct <= 100),
  daily_loss_pct numeric(5,2) not null default 3 check (daily_loss_pct > 0 and daily_loss_pct <= 100),
  max_loss_streak int not null default 3 check (max_loss_streak > 0),
  max_trades_per_day int not null default 5 check (max_trades_per_day > 0),
  monthly_goal numeric(16,2),
  day_boundary text not null default 'jst_midnight' check (day_boundary in ('jst_midnight','ny_close')),
  ai_daily_limit int not null default 20 check (ai_daily_limit >= 0),
  updated_at timestamptz not null default now()
);

-- 2. 取引（1つのポジション）と決済（分割決済に対応） ------------------
create table trades (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  side smallint not null check (side in (1,-1)),          -- 買い=1 / 売り=-1
  lots numeric(10,4) not null check (lots > 0),
  contract_size numeric(12,4) not null check (contract_size > 0), -- 当時の値を残す
  entry_at timestamptz not null,
  entry_price numeric(12,3) not null check (entry_price > 0),
  stop_loss numeric(12,3), take_profit numeric(12,3),
  reason_tags text[] not null default '{}',
  emotion_tags text[] not null default '{}',
  followed_rules boolean,
  reflection text,
  signal_id uuid,                                         -- エントリー時の判定
  source text not null default 'manual' check (source in ('manual','csv')),
  broker_ticket text,
  created_at timestamptz not null default now(),
  unique (user_id, broker_ticket)                         -- 二重取り込みの防止
);

create table trade_exits (
  id uuid primary key default gen_random_uuid(),
  trade_id uuid not null references trades on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  exit_at timestamptz not null,
  exit_price numeric(12,3) not null check (exit_price > 0),
  lots numeric(10,4) not null check (lots > 0),
  commission_usd numeric(12,2) not null default 0,        -- 払った額を正の数で
  swap_usd numeric(12,2) not null default 0,              -- 受取は正、支払は負
  usdjpy numeric(10,4) check (usdjpy > 0),
  pnl_override numeric(16,2)                              -- 口座通貨での手入力
);

create table trade_images (
  id uuid primary key default gen_random_uuid(),
  trade_id uuid not null references trades on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  storage_path text not null
);

-- 決済ロットの合計がエントリーのロットを超えないようにする
create function check_exit_lots() returns trigger language plpgsql as $$
declare total numeric; entry numeric;
begin
  select lots into entry from trades where id = new.trade_id for update;
  select coalesce(sum(lots),0) into total from trade_exits where trade_id = new.trade_id and id <> new.id;
  if total + new.lots > entry then
    raise exception '決済ロットの合計(%)がエントリー(%)を超えています', total + new.lots, entry;
  end if;
  return new;
end $$;
create trigger trade_exits_lots before insert or update on trade_exits
  for each row execute function check_exit_lots();

-- 3. 入出金と、1日のメモ ---------------------------------------------
create table cash_flows (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  at timestamptz not null, amount numeric(16,2) not null check (amount <> 0), note text
);
create table day_notes (
  user_id uuid not null references auth.users on delete cascade,
  day date not null, body text not null, primary key (user_id, day)
);

-- 4. 市場データ（サーバーだけが書き込む） ----------------------------
create table price_bars (
  symbol text not null, timeframe text not null check (timeframe in ('1h','4h','1d')),
  open_at timestamptz not null,
  open numeric(12,4) not null, high numeric(12,4) not null, low numeric(12,4) not null, close numeric(12,4) not null,
  source text not null, fetched_at timestamptz not null default now(),
  primary key (symbol, timeframe, open_at),
  check (high >= greatest(open,close) and low <= least(open,close))
);
create table macro_values (
  series text not null, day date not null, value numeric(12,4) not null,
  source text not null, fetched_at timestamptz not null default now(), primary key (series, day)
);
create table economic_events (
  id text primary key, at timestamptz not null, exact_time boolean not null default true,
  name text not null, country text not null, impact smallint not null check (impact between 1 and 5),
  previous numeric, forecast numeric, actual numeric, unit text,
  source text not null, fetched_at timestamptz not null default now()
);
create table news_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users on delete cascade,   -- 自分で貼り付けた記事だけ入る
  event_key text,                                         -- 同じ出来事をまとめる印
  title text not null, url text, publisher text, published_at timestamptz not null,
  summary text, direction text check (direction in ('up','neutral','down','unknown')),
  impact smallint check (impact between 1 and 5),
  reasoning text, counter_case text, analyzed_at timestamptz, ai_model text
);
create unique index news_url_shared on news_items (url) where user_id is null;

-- 5. 判定と答え合わせ（追加だけできる。変更・削除はできない） --------
create table score_configs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  config jsonb not null, created_at timestamptz not null default now()
);
create table signals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  config_id uuid not null references score_configs,
  at timestamptz not null default now(), expires_at timestamptz not null,
  price numeric(12,3) not null, atr_1h numeric(12,4) not null check (atr_1h > 0),
  score_a numeric(6,2), score_b numeric(6,2), score_c numeric(6,2), total numeric(6,2),
  verdict text not null check (verdict in ('strong_buy','buy','wait','sell','strong_sell')),
  wait_reason text, is_reference boolean not null default false,
  reasons jsonb not null, breakdown jsonb not null
);
create table signal_results (
  signal_id uuid not null references signals,
  horizon_h smallint not null check (horizon_h in (1,4,24,72,120)), -- 数日持つ場合は24・72・120で評価
  evaluated_at timestamptz not null, price numeric(12,3) not null,
  outcome text not null check (outcome in ('hit','miss','draw','not_scored')),
  always_buy_outcome text not null check (always_buy_outcome in ('hit','miss','draw')),
  primary key (signal_id, horizon_h)
);
alter table trades add foreign key (signal_id) references signals;

create function forbid_change() returns trigger language plpgsql as $$
begin raise exception '保存した判定は変更・削除できません'; end $$;
create trigger signals_locked before update or delete on signals for each row execute function forbid_change();
create trigger results_locked before update or delete on signal_results for each row execute function forbid_change();

create table ai_usage (
  user_id uuid not null references auth.users on delete cascade,
  day date not null, calls int not null default 0, primary key (user_id, day)
);

-- 6. 損益の計算 ------------------------------------------------------
create view exit_pnl with (security_invoker = true) as
select e.id, e.trade_id, e.user_id, e.exit_at, e.lots,
  case s.day_boundary
    when 'ny_close' then ((e.exit_at at time zone 'America/New_York') + interval '7 hours')::date
    else (e.exit_at at time zone 'Asia/Tokyo')::date end as day,
  x.usd as pnl_usd,
  coalesce(e.pnl_override, round(case s.account_currency when 'JPY' then x.usd * e.usdjpy else x.usd end, 2)) as pnl
from trade_exits e
join trades t on t.id = e.trade_id
join settings s on s.user_id = e.user_id
cross join lateral (select round((e.exit_price - t.entry_price) * e.lots * t.contract_size * t.side
  - e.commission_usd + e.swap_usd, 2) as usd) x;

create view daily_pnl with (security_invoker = true) as
select user_id, day, sum(pnl) as pnl, count(distinct trade_id) as trades from exit_pnl group by user_id, day;

-- 7. 索引とアクセス制限 ----------------------------------------------
create index on trades (user_id, entry_at desc);
create index on trade_exits (user_id, exit_at desc);
create index on trade_exits (trade_id);
create index on news_items (published_at desc);
create index on economic_events (at);
create index on signals (user_id, at desc);

do $$ declare t text; begin
  foreach t in array array['settings','trades','trade_exits','trade_images','cash_flows','day_notes'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy own on %I for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
  foreach t in array array['score_configs','signals','ai_usage'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy own_read on %I for select to authenticated using (user_id = auth.uid())', t);
  end loop;
  foreach t in array array['price_bars','macro_values','economic_events'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy read_all on %I for select to authenticated using (true)', t);
  end loop;
end $$;
alter table news_items enable row level security;
create policy news_read on news_items for select to authenticated using (user_id is null or user_id = auth.uid());
alter table signal_results enable row level security;
create policy results_read on signal_results for select to authenticated
  using (exists (select 1 from signals s where s.id = signal_id and s.user_id = auth.uid()));
