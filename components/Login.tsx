"use client";
import { useState } from "react";
import { supabase } from "../lib/store.ts";

export default function Login() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    const { error } = await supabase!.auth.signInWithPassword({ email: String(f.get("email")).trim(), password: String(f.get("password")) });
    setBusy(false);
    if (error) setError(error.code === "invalid_credentials" ? "メールアドレスかパスワードが違います" : `ログインできませんでした：${error.message}`);
  };
  return (
    <form className="login" onSubmit={submit}>
      <h1>ゴールド手帳</h1>
      <label>メールアドレス<input name="email" type="email" autoComplete="username" required /></label>
      <label>パスワード<input name="password" type="password" autoComplete="current-password" required /></label>
      {error && <p className="err" role="alert">{error}</p>}
      <button className="btn main-btn" disabled={busy}>{busy ? "ログインしています" : "ログイン"}</button>
    </form>
  );
}
