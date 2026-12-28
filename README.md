# ゴールド手帳

XAUUSD（ゴールド）の取引記録、収支カレンダー、資金管理をまとめた、自分専用のWebアプリです。

このアプリは記録と計算のための道具です。利益を保証するものではなく、注文や自動売買の機能はありません。

## 今できること

- 取引の記録（分割決済、スワップ、手数料、エントリー理由、感情、反省メモ、チャート画像）
- 収支カレンダー（日、週、月、年の合計と月間目標）
- ロット計算と、損失上限・連敗・取引回数に達したときの「今日は終了」表示
- 入金と出金、バックアップの書き出しと読み込み

成績の分析、価格とチャート、ニュース分析、売買判定は、これから作ります。全体の計画は [docs/spec.md](docs/spec.md) にあります。

## 動かす

Node.js 22.18以上が必要です。

```bash
npm ci
npm run dev
```

http://localhost:3000 を開くと「お試しモード」で動きます。記録はそのブラウザにだけ保存されます。

## スマホとPCで同じ記録を使う

1. [Supabase](https://supabase.com/dashboard) でプロジェクトを作る。地域は Northeast Asia (Tokyo) を選ぶ
2. SQL Editor に [supabase/schema.sql](supabase/schema.sql) の全文を貼り付けて、1回だけ実行する
3. Authentication の Users で、自分のユーザーを1人追加する
4. Authentication の設定で「Allow new users to sign up」をオフにする
5. プロジェクトのURLと、`sb_publishable_` で始まる公開用のキーを控える
6. [Vercel](https://vercel.com/new) でこのリポジトリを読み込み、`.env.example` にある2つの環境変数を入れて公開する

`sb_secret_` で始まるキーは使いません。画面、コード、環境変数のどこにも入れないでください。

## テスト

```bash
npm test           # 損益、残高、ロット、連敗の計算
npm run typecheck  # 型の確認
supabase/test.sh   # データベースの制限（PostgreSQL 15以上が必要）
```
