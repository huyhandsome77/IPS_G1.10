"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  clearStoredAuthSession,
  fetchCurrentUser,
  getStoredAuthSession,
  loginWithPassword,
  type AuthSession,
} from "@/lib/api/auth";
import { loginDestination } from "@/lib/login-navigation";

function loginError(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if (/credentials|invalid login/i.test(message)) return "Email hoặc mật khẩu không đúng. Vui lòng thử lại.";
  if (/too many|rate limit/i.test(message)) return "Bạn đã thử đăng nhập nhiều lần. Vui lòng đợi một phút rồi thử lại.";
  if (/mapping|active internal|account|banned/i.test(message)) return "Tài khoản chưa được kích hoạt hoặc chưa được liên kết. Vui lòng liên hệ quản trị viên.";
  if (message.startsWith("Không thể")) return message;
  return "Không thể đăng nhập lúc này. Vui lòng kiểm tra kết nối và thử lại.";
}

export default function LoginForm({ onSuccess }: { onSuccess?: (session: AuthSession) => void }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (onSuccess || !getStoredAuthSession()) return;
    let active = true;
    fetchCurrentUser().then(profile => {
      if (!active || !profile) return;
      const params = new URLSearchParams(window.location.search);
      router.replace(loginDestination(params.get("next") ?? params.get("returnUrl"), profile.permissions));
    }).catch(() => {});
    return () => { active = false; };
  }, [onSuccess, router]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setError("");
    setSubmitting(true);
    try {
      await loginWithPassword(email, password);
      setPassword("");
      const profile = await fetchCurrentUser();
      const session = getStoredAuthSession();
      if (!profile || !session) {
        clearStoredAuthSession();
        throw new Error("Không thể tải thông tin tài khoản. Vui lòng đăng nhập lại.");
      }
      if (onSuccess) onSuccess(session);
      else {
        const params = new URLSearchParams(window.location.search);
        router.replace(loginDestination(params.get("next") ?? params.get("returnUrl"), profile.permissions));
      }
    } catch (cause) {
      clearStoredAuthSession();
      setError(loginError(cause));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5" aria-label="Đăng nhập">
      <div>
        <label htmlFor="login-email" className="mb-2 block text-sm font-medium text-slate-700">Email</label>
        <input id="login-email" name="email" type="email" autoComplete="username" autoCapitalize="none" spellCheck={false}
          required maxLength={254} disabled={submitting} value={email} onChange={event => setEmail(event.target.value)}
          placeholder="Email tài khoản nội bộ"
          className="h-12 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 outline-none transition focus:border-blue-600 focus:ring-3 focus:ring-blue-100 disabled:bg-slate-50" />
      </div>
      <div>
        <label htmlFor="login-password" className="mb-2 block text-sm font-medium text-slate-700">Mật khẩu</label>
        <div className="relative">
          <input id="login-password" name="password" type={showPassword ? "text" : "password"} autoComplete="current-password"
            required maxLength={1024} disabled={submitting} value={password} onChange={event => setPassword(event.target.value)}
            placeholder="Nhập mật khẩu của bạn"
            className="h-12 w-full rounded-lg border border-slate-300 bg-white py-3 pr-16 pl-3.5 text-sm text-slate-900 outline-none transition focus:border-blue-600 focus:ring-3 focus:ring-blue-100 disabled:bg-slate-50" />
          <button type="button" onClick={() => setShowPassword(value => !value)} aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
            aria-pressed={showPassword} className="absolute inset-y-1 right-1 rounded-md px-3 text-xs font-semibold text-slate-500 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-600">
            {showPassword ? "Ẩn" : "Hiện"}
          </button>
        </div>
      </div>
      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm leading-6 text-red-700">{error}</p>}
      <button type="submit" disabled={submitting} aria-busy={submitting}
        className="flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white transition hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-wait disabled:opacity-60">
        {submitting && <span aria-hidden="true" className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />}
        {submitting ? "Đang đăng nhập…" : "Đăng nhập"}
        {!submitting && <span aria-hidden="true">→</span>}
      </button>
      <p className="text-center text-xs leading-5 text-slate-500">Cần hỗ trợ truy cập? Liên hệ quản trị viên hệ thống.</p>
    </form>
  );
}
