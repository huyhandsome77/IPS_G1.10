import type { Metadata } from "next";
import LoginForm from "@/components/auth/LoginForm";

export const metadata: Metadata = { title: "Đăng nhập | GTEL OTS" };

export default function LoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#F3F6FA] px-4 py-8 text-slate-900 sm:px-8">
      <section className="grid w-full max-w-[1040px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl shadow-slate-200/50 md:min-h-[640px] md:grid-cols-[0.95fr_1.05fr]">
        <div className="relative flex flex-col justify-between overflow-hidden bg-[#102237] p-7 text-white sm:p-10 md:p-12">
          <div className="relative z-10 flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl border border-white/20 bg-white/10">
              <svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                <path d="m12 3 8 4v5c0 5-8 9-8 9s-8-4-8-9V7l8-4Z" /><path d="m8.5 12 2.3 2.3 4.7-5" />
              </svg>
            </span>
            <div><p className="text-lg font-bold tracking-wide">GTEL OTS</p><p className="mt-0.5 text-xs text-slate-400">HỆ THỐNG QUẢN LÝ TÀI SẢN</p></div>
          </div>
          <div className="relative z-10 my-10 max-w-sm md:my-20">
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/15 px-3 py-1.5 text-xs text-blue-200"><span className="size-1.5 rounded-full bg-blue-300" />Không gian làm việc nội bộ</div>
            <h1 className="text-3xl leading-tight font-semibold tracking-tight sm:text-4xl">Quản lý tài sản.<br /><span className="text-blue-300">Kiểm soát truy cập.</span></h1>
            <p className="mt-5 text-sm leading-7 text-slate-300">Tra cứu tài sản và thực hiện công việc theo đúng quyền, đúng phạm vi được cấp.</p>
          </div>
          <p className="relative z-10 hidden border-t border-white/15 pt-5 text-xs leading-6 text-slate-400 md:block">Tài khoản và quyền truy cập được quản lý tập trung bởi đơn vị của bạn.</p>
          <div aria-hidden="true" className="pointer-events-none absolute -right-24 -bottom-20 size-80 rounded-full border-[48px] border-white/[0.025]" />
        </div>
        <div className="flex flex-col justify-center px-6 py-10 sm:px-12 md:px-14">
          <p className="mb-2 text-xs font-semibold tracking-[0.15em] text-blue-600">CHÀO MỪNG TRỞ LẠI</p>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">Đăng nhập</h2>
          <p className="mt-2 mb-8 text-sm leading-6 text-slate-500">Nhập tài khoản nội bộ để tiếp tục.</p>
          <LoginForm />
        </div>
      </section>
    </main>
  );
}
