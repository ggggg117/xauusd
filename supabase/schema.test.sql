-- ローカルのPostgreSQLで動かす確認用。Supabaseが持つauthの部分だけ仮に作る。
\set ON_ERROR_STOP on
create role authenticated; create schema auth; create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid',true),'')::uuid $$;
\i schema.sql
grant usage on schema public, auth to authenticated; grant all on all tables in schema public to authenticated;
insert into auth.users values ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');
insert into settings(user_id,account_currency,initial_balance) values ('00000000-0000-0000-0000-000000000001','USD',1000);
insert into settings(user_id) values ('00000000-0000-0000-0000-000000000002');
create function pg_temp.fails(q text) returns boolean language plpgsql as $$ begin execute q; return false; exception when others then return true; end $$;
create function pg_temp.ok(name text, v boolean) returns void language plpgsql as $$ begin if v is not true then raise exception 'NG: %', name; end if; raise notice 'OK: %', name; end $$;
insert into trades(id,user_id,side,lots,contract_size,entry_at,entry_price) values
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001',1,0.10,100,'2026-12-21 01:00Z',4200),
 ('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001',-1,0.05,100,'2026-12-22 01:00Z',4210),
 ('10000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000002',1,0.10,100,'2026-12-22 01:00Z',4200);
insert into trade_exits(trade_id,user_id,exit_at,exit_price,lots,usdjpy) values
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','2026-12-21 15:30Z',4208.5,0.10,null),
 ('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','2026-12-22 03:00Z',4216,0.05,null),
 ('10000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000002','2026-12-22 03:00Z',4210,0.04,150),
 ('10000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000002','2026-12-22 04:00Z',4205,0.06,150);
select pg_temp.ok('テスト1 買い +85.00ドル', (select pnl=85.00 from exit_pnl where trade_id='10000000-0000-0000-0000-000000000001'));
select pg_temp.ok('テスト2 売り -30.00ドル', (select pnl=-30.00 from exit_pnl where trade_id='10000000-0000-0000-0000-000000000002'));
select pg_temp.ok('テスト3 合計 +55ドル', (select sum(pnl)=55 from exit_pnl where user_id='00000000-0000-0000-0000-000000000001'));
select pg_temp.ok('日本時間0時で日付が変わる(UTC 15:30→翌日)', (select day='2026-12-22' from exit_pnl where trade_id='10000000-0000-0000-0000-000000000001'));
select pg_temp.ok('分割決済と円換算 (40+30)ドル×150=10,500円で取引は1件', (select pnl=10500 and trades=1 from daily_pnl where user_id='00000000-0000-0000-0000-000000000002'));
select pg_temp.ok('決済ロットの超過を拒否', pg_temp.fails($q$insert into trade_exits(trade_id,user_id,exit_at,exit_price,lots) values('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001',now(),4200,0.01)$q$));
update settings set day_boundary='ny_close' where user_id='00000000-0000-0000-0000-000000000001';
select pg_temp.ok('NY終了区切り(UTC 15:30は当日扱い)', (select day='2026-12-21' from exit_pnl where trade_id='10000000-0000-0000-0000-000000000001'));
insert into score_configs(id,user_id,config) values('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','{}');
insert into signals(id,user_id,config_id,expires_at,price,atr_1h,verdict,reasons,breakdown) values('30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',now(),4200,9,'buy','[]','{}');
select pg_temp.ok('判定の書き換えを拒否', pg_temp.fails('update signals set verdict=''sell'''));
select pg_temp.ok('判定の削除を拒否', pg_temp.fails('delete from signals'));
set role authenticated; select set_config('app.uid','00000000-0000-0000-0000-000000000002',false);
select pg_temp.ok('他人の取引・損益・判定は見えない', (select count(*) from trades)=1 and (select count(distinct user_id) from exit_pnl)=1 and (select count(*) from signals)=0);
select pg_temp.ok('他人の名義で書き込めない', pg_temp.fails($q$insert into cash_flows(user_id,at,amount) values('00000000-0000-0000-0000-000000000001',now(),1)$q$));
select pg_temp.ok('画面側から判定を作れない', pg_temp.fails($q$insert into score_configs(user_id,config) values('00000000-0000-0000-0000-000000000002','{}')$q$));
