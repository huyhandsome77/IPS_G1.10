"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { clearStoredAuthSession, fetchCurrentUser, getStoredAuthSession, logoutSession, subscribeAuthSession } from "@/lib/api/auth";
import { createPermissionGrant, fetchPermissionOverview, PermissionApiError, revokePermissionGrant } from "@/lib/api/permissions";
import { permissionLabel, scopeLabel, scopeLabels } from "@/lib/permission-labels";
import type { AdminPermissionsOverview, ManagedGrant, PermissionScopeType } from "@/types/permissions";

const control = "h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400";
const secondary = "rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";
const emptySession = () => null;

function Pager({ page, total, size, busy, change }: { page: number; total: number; size: number; busy: boolean; change: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / size));
  return <div className="flex items-center justify-between gap-2 border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
    <span>Trang {page}/{pages} · {total} kết quả</span>
    <div className="flex gap-1"><button className="rounded border border-slate-200 px-2.5 py-1.5 hover:bg-slate-50 disabled:opacity-35" disabled={busy || page <= 1} onClick={() => change(page - 1)} aria-label="Trang trước">←</button>
      <button className="rounded border border-slate-200 px-2.5 py-1.5 hover:bg-slate-50 disabled:opacity-35" disabled={busy || page >= pages} onClick={() => change(page + 1)} aria-label="Trang sau">→</button></div>
  </div>;
}

function RevokeDialog({ grant, userName, busy, error, close, confirm }: { grant: ManagedGrant; userName: string; busy: boolean; error: string; close: () => void; confirm: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const dialog = ref.current; dialog?.showModal(); return () => dialog?.close(); }, []);
  return <dialog ref={ref} onCancel={event => { if (busy) event.preventDefault(); }} onClose={close} aria-labelledby="revoke-title"
    className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-slate-200 bg-white p-6 text-slate-900 shadow-xl backdrop:bg-slate-900/40">
    <h2 id="revoke-title" className="text-lg font-bold">Thu hồi quyền?</h2>
    <p className="mt-3 text-sm leading-6 text-slate-600">Thu hồi <strong>{grant.name}</strong> trong phạm vi <strong>{scopeLabel(grant.scope, grant.departmentId, grant.locationId)}</strong> của <strong>{userName}</strong>.</p>
    <p className="mt-2 text-xs leading-5 text-slate-500">Các quyền và phạm vi khác của tài khoản được giữ nguyên.</p>
    {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    <div className="mt-6 flex justify-end gap-2"><button className={secondary} disabled={busy} onClick={close}>Giữ lại</button>
      <button className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50" disabled={busy} onClick={confirm}>{busy ? "Đang thu hồi…" : "Thu hồi quyền"}</button></div>
  </dialog>;
}

export default function PermissionsPanel() {
  const router = useRouter();
  const session = useSyncExternalStore(subscribeAuthSession, getStoredAuthSession, emptySession);
  const [query, setQuery] = useState({ search: "", userId: undefined as string | undefined, userPage: 1, grantPage: 1 });
  const [search, setSearch] = useState("");
  const [overview, setOverview] = useState<AdminPermissionsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [roleId, setRoleId] = useState("");
  const [permission, setPermission] = useState("");
  const [scope, setScope] = useState("");
  const [targetId, setTargetId] = useState("");
  const [expires, setExpires] = useState("");
  const [saving, setSaving] = useState(false);
  const [pending, setPending] = useState<ManagedGrant | null>(null);
  const [revokeError, setRevokeError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetchPermissionOverview(query, controller.signal).then(data => {
      if (controller.signal.aborted) return;
      setOverview(data); setForbidden(false); setError("");
      setRoleId(current => data.memberships.some(role => role.id === current) ? current : "");
    }).catch(cause => {
      if (controller.signal.aborted) return;
      if (cause instanceof PermissionApiError && cause.status === 401) {
        clearStoredAuthSession(); router.replace("/login?next=%2Fpermissions"); return;
      }
      if (cause instanceof PermissionApiError && cause.code === "ADMIN_REQUIRED") { setOverview(null); setForbidden(true); setError(""); }
      else setError(cause instanceof Error ? cause.message : "Không thể tải danh sách quyền.");
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [query, reloadKey, router]);

  const selected = overview?.selectedUser;
  const membership = overview?.memberships.find(role => role.id === roleId);
  const choice = membership?.permissions.find(item => item.code === permission);
  const disabled = loading || saving || Boolean(error);
  const canGrant = !disabled && selected?.isActive && selected.hasLogin && membership?.active && choice && scope;

  function refresh() { setLoading(true); setError(""); setReloadKey(value => value + 1); void fetchCurrentUser().catch(() => null); }
  function changeQuery(next: Partial<typeof query>) {
    setLoading(true); setError(""); setNotice(""); setQuery(current => ({ ...current, ...next }));
  }
  function chooseUser(id: string) { setRoleId(""); setPermission(""); setScope(""); setTargetId(""); setExpires(""); changeQuery({ userId: id, grantPage: 1 }); }
  async function grant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canGrant || !membership || !choice) return;
    setSaving(true); setError(""); setNotice("");
    try {
      const result = await createPermissionGrant({ userRoleId: membership.id, permission: choice.code, scope: scope as PermissionScopeType,
        ...(scope.startsWith("DEPARTMENT") ? { departmentId: targetId } : {}), ...(scope.startsWith("LOCATION") ? { locationId: targetId } : {}),
        ...(expires ? { expiresAt: new Date(expires).toISOString() } : {}),
      });
      setNotice(result.message); setPermission(""); setScope(""); setTargetId(""); setExpires("");
      if (result.data.userId === session?.user.id) await fetchCurrentUser();
      refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Không thể cấp quyền."); }
    finally { setSaving(false); }
  }
  async function revoke() {
    if (!pending || saving) return;
    setSaving(true); setRevokeError("");
    try {
      const result = await revokePermissionGrant(pending.id);
      setPending(null); setNotice(result.message);
      if (result.data.userId === session?.user.id) await fetchCurrentUser();
      if (overview?.grants.length === 1 && query.grantPage > 1) changeQuery({ grantPage: query.grantPage - 1 });
      else refresh();
    } catch (cause) { setRevokeError(cause instanceof Error ? cause.message : "Không thể thu hồi quyền."); }
    finally { setSaving(false); }
  }

  return <div className="space-y-5">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div><p className="mb-1 text-xs font-semibold tracking-wider text-blue-600">QUẢN TRỊ TRUY CẬP</p><h1 className="text-2xl font-bold tracking-tight text-slate-900">Quản lý quyền</h1><p className="mt-1.5 text-sm text-slate-500">Cấp và thu hồi quyền theo tài khoản, vai trò và phạm vi dữ liệu.</p></div>
      <div className="flex gap-2"><button className={secondary} disabled={loading || saving} onClick={refresh}>↻ Làm mới</button>
        <button className={secondary} disabled={saving} onClick={async () => { setSaving(true); await logoutSession(); router.replace("/login"); }}>Đăng xuất</button></div>
    </div>
    {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}
    {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"><span>{error}</span><button className="font-semibold underline" onClick={refresh}>Thử lại</button></div>}
    {loading && !overview && <div role="status" className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">Đang tải quyền truy cập…</div>}

    {forbidden && <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-semibold">Quyền của tôi</h2><p className="mt-1 text-sm text-slate-500">{session?.user.fullName} · {session?.user.email}</p></div><span className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600">{session?.permissions?.length ?? 0} quyền</span></div>
      <p className="my-5 rounded-lg bg-blue-50 p-3 text-sm leading-6 text-blue-900">Chỉ quản trị viên được cấp hoặc thu hồi quyền. Dưới đây là quyền hiện tại của tài khoản bạn.</p>
      <div className="divide-y divide-slate-100">{session?.permissionCatalog?.map(entry => <div key={entry.permission} className="flex flex-wrap justify-between gap-2 py-3"><div><p className="text-sm font-medium">{permissionLabel(entry.permission)}</p><p className="mt-0.5 font-mono text-xs text-slate-500">{entry.permission}</p></div><div className="flex flex-wrap gap-1.5">{entry.scopes.map((item, index) => <span key={index} className="h-fit rounded-md bg-slate-100 px-2 py-1 text-xs text-slate-600">{scopeLabel(item.type, item.departmentId, item.locationId)}</span>)}</div></div>)}
        {!session?.permissionCatalog?.length && <p className="py-6 text-center text-sm text-slate-500">Tài khoản chưa được cấp quyền nghiệp vụ.</p>}</div>
      <Link href="/assets" className="mt-5 inline-block text-sm font-semibold text-blue-600 hover:underline">Đến hồ sơ tài sản →</Link>
    </section>}

    {overview && !forbidden && <div className="grid items-start gap-5 xl:grid-cols-[280px_minmax(0,1fr)]" aria-busy={loading}>
      <aside className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 p-4"><h2 className="mb-3 font-semibold text-slate-900">Tài khoản <span className="ml-1 text-xs font-normal text-slate-400">{overview.usersTotal}</span></h2>
          <form onSubmit={event => { event.preventDefault(); changeQuery({ search, userId: undefined, userPage: 1, grantPage: 1 }); }} className="flex gap-2" role="search">
            <input aria-label="Tìm tài khoản" className={control} value={search} maxLength={100} onChange={event => setSearch(event.target.value)} placeholder="Tên hoặc email" /><button className="shrink-0 rounded-lg bg-slate-100 px-3 text-sm font-medium text-slate-700 hover:bg-slate-200" type="submit">Tìm</button>
          </form>
        </div>
        <div className="max-h-[420px] overflow-y-auto py-1">{overview.users.map(user => <button key={user.id} onClick={() => chooseUser(user.id)} disabled={saving} aria-current={selected?.id === user.id ? "true" : undefined}
          className={`flex w-full items-start gap-3 border-l-3 px-4 py-3 text-left transition ${selected?.id === user.id ? "border-blue-600 bg-blue-50" : "border-transparent hover:bg-slate-50"}`}>
          <span className={`flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-bold ${selected?.id === user.id ? "bg-blue-100 text-blue-700" : "bg-slate-100 text-slate-500"}`}>{user.fullName.trim().split(/\s+/).slice(-2).map(word => word[0]).join("").toUpperCase()}</span>
          <span className="min-w-0"><span className="block truncate text-sm font-semibold text-slate-800">{user.fullName}</span><span className="mt-0.5 block truncate text-xs text-slate-500">{user.email}</span>{!user.isActive && <span className="text-xs text-amber-700">Ngừng hoạt động</span>}</span>
        </button>)}{!overview.users.length && <p className="p-6 text-center text-sm text-slate-500">Không tìm thấy tài khoản.</p>}</div>
        <Pager page={overview.userPage} total={overview.usersTotal} size={overview.pageSize} busy={disabled} change={userPage => changeQuery({ userPage })} />
      </aside>

      <div className="min-w-0 space-y-5">
        {selected ? <>
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-semibold text-slate-900">{selected.fullName}</h2><p className="mt-1 text-sm text-slate-500">{selected.email} <span className="text-slate-300">/</span> ID {selected.id}</p></div><span className={`rounded-full px-2.5 py-1 text-xs font-medium ${selected.isActive && selected.hasLogin ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>{!selected.isActive ? "Ngừng hoạt động" : !selected.hasLogin ? "Chưa liên kết đăng nhập" : "Đang hoạt động"}</span></div>
            <div className="mt-4 flex flex-wrap gap-2">{overview.memberships.map(role => <span key={role.id} className={`rounded-md border px-2.5 py-1 text-xs ${role.active ? "border-blue-100 bg-blue-50 text-blue-800" : "border-slate-200 bg-slate-50 text-slate-400"}`}>{role.roleCode} · {role.roleName}{!role.active ? " (không hiệu lực)" : ""}</span>)}{!overview.memberships.length && <p className="text-sm text-slate-500">Tài khoản chưa có vai trò. Liên hệ đơn vị quản trị tài khoản để gán vai trò trước.</p>}</div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="font-semibold text-slate-900">Cấp quyền</h2><p className="mt-1 text-xs leading-5 text-slate-500">Chọn một vai trò đã có và phạm vi cụ thể cho quyền mới.</p>
            <form onSubmit={grant} className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="space-y-1.5 text-xs font-medium text-slate-600"><span>Vai trò</span><select required className={control} disabled={disabled || !selected.isActive || !selected.hasLogin} value={roleId} onChange={event => { setRoleId(event.target.value); setPermission(""); setScope(""); setTargetId(""); }}><option value="">Chọn vai trò</option>{overview.memberships.map(role => <option key={role.id} value={role.id} disabled={!role.active || !role.permissions.length}>{role.roleCode} — {role.roleName}{!role.permissions.length ? " (không có quyền nghiệp vụ)" : ""}</option>)}</select></label>
              <label className="space-y-1.5 text-xs font-medium text-slate-600"><span>Quyền</span><select required className={control} disabled={disabled || !membership?.active} value={permission} onChange={event => { setPermission(event.target.value); setScope(""); setTargetId(""); }}><option value="">Chọn quyền cần cấp</option>{membership?.permissions.map(item => <option key={item.code} value={item.code}>{item.name}</option>)}</select></label>
              <label className="space-y-1.5 text-xs font-medium text-slate-600"><span>Phạm vi dữ liệu</span><select required className={control} disabled={disabled || !choice} value={scope} onChange={event => { setScope(event.target.value); setTargetId(""); }}><option value="">Chọn phạm vi</option>{choice?.scopes.map(item => <option key={item} value={item}>{scopeLabels[item]}</option>)}</select></label>
              {scope.startsWith("DEPARTMENT") || scope.startsWith("LOCATION") ? <label className="space-y-1.5 text-xs font-medium text-slate-600"><span>{scope.startsWith("DEPARTMENT") ? "Đơn vị" : "Vị trí"}</span><select required className={control} disabled={disabled} value={targetId} onChange={event => setTargetId(event.target.value)}><option value="">Chọn {scope.startsWith("DEPARTMENT") ? "đơn vị" : "vị trí"}</option>{(scope.startsWith("DEPARTMENT") ? overview.departments : overview.locations).map(item => <option key={item.id} value={item.id}>{item.name} (#{item.id})</option>)}</select></label> : <label className="space-y-1.5 text-xs font-medium text-slate-600"><span>Hết hạn <span className="font-normal text-slate-400">(không bắt buộc)</span></span><input type="datetime-local" className={control} disabled={disabled || !choice} value={expires} onChange={event => setExpires(event.target.value)} /></label>}
              {(scope.startsWith("DEPARTMENT") || scope.startsWith("LOCATION")) && <label className="space-y-1.5 text-xs font-medium text-slate-600"><span>Hết hạn <span className="font-normal text-slate-400">(không bắt buộc)</span></span><input type="datetime-local" className={control} disabled={disabled} value={expires} onChange={event => setExpires(event.target.value)} /></label>}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 sm:col-span-2"><p className="max-w-sm text-xs leading-5 text-slate-500">{permission === "asset.qr.read" ? "Xem/in QR cần thêm quyền xem hồ sơ trong phạm vi giao nhau." : "Quyền có hiệu lực sau khi cấp thành công. Các quyền khác được giữ nguyên."}</p><button type="submit" disabled={!canGrant} className="shrink-0 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40">{saving && !pending ? "Đang cấp…" : "+ Cấp quyền"}</button></div>
            </form>
          </section>

          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4"><h2 className="font-semibold text-slate-900">Quyền đã cấp</h2><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-600">{overview.grantsTotal}</span></div>
            <div className="overflow-x-auto"><table className="w-full min-w-[640px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-5 py-3 font-medium">Quyền / Vai trò</th><th className="px-4 py-3 font-medium">Phạm vi</th><th className="px-4 py-3 font-medium">Trạng thái</th><th className="px-4 py-3 text-right font-medium">Thao tác</th></tr></thead>
              <tbody className="divide-y divide-slate-100">{overview.grants.map(item => <tr key={item.id} className="hover:bg-slate-50/60"><td className="px-5 py-3.5"><p className="font-medium text-slate-800">{item.name}</p><p className="mt-1 font-mono text-[11px] text-slate-400">{item.permission} · {item.roleCode}</p></td><td className="max-w-[200px] px-4 py-3.5 text-xs leading-5 text-slate-600">{scopeLabel(item.scope, item.departmentId, item.locationId)}</td><td className="px-4 py-3.5"><span className={`whitespace-nowrap rounded-full px-2 py-1 text-[11px] ${item.effective ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}>{item.effective ? "Hiệu lực" : "Không hiệu lực"}</span>{item.expiresAt && <p className="mt-2 text-[11px] text-slate-400">Đến {new Date(item.expiresAt).toLocaleString("vi-VN")}</p>}</td><td className="px-4 py-3.5 text-right"><button className="rounded-md px-2 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-40" disabled={disabled} onClick={() => { setPending(item); setRevokeError(""); }} aria-label={`Thu hồi ${item.name}, ${scopeLabel(item.scope, item.departmentId, item.locationId)}`}>Thu hồi</button></td></tr>)}
                {!overview.grants.length && <tr><td colSpan={4} className="px-5 py-10 text-center text-sm text-slate-500">Tài khoản chưa có quyền được cấp trong danh sách này.</td></tr>}</tbody>
            </table></div>
            <Pager page={overview.grantPage} total={overview.grantsTotal} size={overview.pageSize} busy={disabled} change={grantPage => changeQuery({ grantPage })} />
          </section>
        </> : <div className="rounded-xl border border-dashed border-slate-300 p-12 text-center text-sm text-slate-500">Chọn tài khoản để xem và quản lý quyền.</div>}
      </div>
    </div>}
    {pending && <RevokeDialog grant={pending} userName={selected?.fullName ?? "tài khoản đã chọn"} busy={saving} error={revokeError} close={() => { if (!saving) setPending(null); }} confirm={revoke} />}
  </div>;
}
