-- ローカルのPostgreSQLで動かす確認用。Supabaseが持つ部分（権限の役割、auth、storage）だけ仮に作る。
\set ON_ERROR_STOP on
create role anon; create role authenticated; create role service_role;
create schema auth; create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid',true),'')::uuid $$;
create schema storage;
create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects(bucket_id text, name text); alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name,'/'))[1:cardinality(string_to_array(name,'/'))-1] $$;
\ir schema.sql
grant usage on schema auth, storage to authenticated, anon; grant select, insert on storage.objects to authenticated;

create function pg_temp.fails(q text) returns boolean language plpgsql as $$ begin execute q; return false; exception when others then return true; end $$;
create function pg_temp.ok(name text, v boolean) returns void language plpgsql as $$ begin if v is not true then raise exception 'NG: %', name; end if; raise notice 'OK: %', name; end $$;
create function pg_temp.login(n int) returns void language sql as $$ select set_config('app.uid', '00000000-0000-0000-0000-00000000000'||n, false) $$;
create function pg_temp.trade(id int, lots numeric, exits jsonb) returns jsonb language sql as $$ select jsonb_build_object(
  'id','10000000-0000-0000-0000-00000000000'||id,'side',1,'lots',lots,'contract_size',1,'hold','days','entry_at','2026-12-21T01:00:00Z','entry_price',4200,
  'stop_loss',4160.5,'take_profit',null,'reason_tags',array['押し目買い'],'emotion_tags',array[]::text[],'followed_rules',true,'reflection','メモ','exits',exits) $$;
create function pg_temp.exit(id int, lots numeric) returns jsonb language sql as $$ select jsonb_build_object(
  'id','20000000-0000-0000-0000-00000000000'||id,'exit_at','2026-12-22T01:00:00Z','exit_price',4210,'lots',lots,'commission_usd',0,'swap_usd',-0.3,'usdjpy',162.65,'pnl_override',null) $$;
insert into auth.users values ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');

set role authenticated; select pg_temp.login(1);
insert into settings(user_id) values (auth.uid());
select pg_temp.ok('設定の初期値はマイクロ口座・1万円', (select contract_size=1 and min_lot=0.1 and initial_balance=10000 from settings));
select save_trade(pg_temp.trade(1, 0.3, jsonb_build_array(pg_temp.exit(1,0.1), pg_temp.exit(2,0.2))));
select pg_temp.ok('取引と分割決済をまとめて保存', (select hold='days' and stop_loss=4160.5 and reason_tags=array['押し目買い'] from trades) and (select sum(lots)=0.3 from trade_exits));
select save_trade(pg_temp.trade(1, 0.2, jsonb_build_array(pg_temp.exit(1,0.2))));
select pg_temp.ok('編集で決済を減らせる', (select lots=0.2 from trades) and (select count(*)=1 and sum(lots)=0.2 from trade_exits));
select pg_temp.ok('決済ロットの超過を拒否', pg_temp.fails($q$select save_trade(pg_temp.trade(1, 0.2, jsonb_build_array(pg_temp.exit(1,0.2), pg_temp.exit(2,0.1))))$q$));
select pg_temp.ok('失敗したときは元の記録が残る', (select count(*)=1 and sum(lots)=0.2 from trade_exits));
insert into storage.objects values ('charts','00000000-0000-0000-0000-000000000001/a.jpg');
select pg_temp.ok('他人のフォルダに画像を置けない', pg_temp.fails($q$insert into storage.objects values ('charts','00000000-0000-0000-0000-000000000002/a.jpg')$q$));

reset role;
insert into score_configs(id,user_id,config) values('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','{}');
insert into signals(id,user_id,config_id,expires_at,price,atr_1h,verdict,reasons,breakdown) values('30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',now(),4200,9,'buy','[]','{}');
select pg_temp.ok('判定の書き換えを拒否', pg_temp.fails('update signals set verdict=''sell'''));
select pg_temp.ok('判定の削除を拒否', pg_temp.fails('delete from signals'));

set role authenticated; select pg_temp.login(2);
select pg_temp.ok('他人の記録は見えない', (select count(*) from trades)=0 and (select count(*) from trade_exits)=0 and (select count(*) from settings)=0 and (select count(*) from signals)=0 and (select count(*) from storage.objects)=0);
select pg_temp.ok('他人の取引を上書きできない', pg_temp.fails('select save_trade(pg_temp.trade(1, 9, ''[]''))'));
select pg_temp.ok('他人の取引に決済を付けられない', pg_temp.fails($q$insert into trade_exits(trade_id,user_id,exit_at,exit_price,lots) values('10000000-0000-0000-0000-000000000001',auth.uid(),now(),1,0.01)$q$));
select pg_temp.ok('他人の名義で書き込めない', pg_temp.fails($q$insert into cash_flows(user_id,at,amount) values('00000000-0000-0000-0000-000000000001',now(),1)$q$));
select pg_temp.ok('画面側から判定や市場データを作れない', pg_temp.fails($q$insert into score_configs(user_id,config) values(auth.uid(),'{}')$q$) and pg_temp.fails($q$insert into macro_values values('x','2026-01-01',1,'x')$q$));
reset role; set role anon;
select pg_temp.ok('ログインしていない人は何も読めない', pg_temp.fails('select * from trades') and pg_temp.fails('select * from price_bars') and pg_temp.fails('select save_trade(''{}'')'));
