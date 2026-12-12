"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";

import AssetLayout from "@/components/assets/AssetLayout";
import { fetchRecoveryById, fetchTransferById } from "@/lib/api/movements";

function MovementDocumentRedirectContent({ id }: { id: string }) {
  const router = useRouter();
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    let mounted = true;

    async function resolveDoc() {
      const transfer = await fetchTransferById(id).catch(() => null);
      if (!mounted) return;
      if (transfer) {
        router.replace(`/movements/transfers/${encodeURIComponent(id)}`);
        return;
      }

      const recovery = await fetchRecoveryById(id).catch(() => null);
      if (!mounted) return;
      if (recovery) {
        router.replace(`/movements/recalls/${encodeURIComponent(id)}`);
        return;
      }

      setNotFound(true);
    }

    void resolveDoc();
    return () => {
      mounted = false;
    };
  }, [id, router]);

  if (!notFound) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
        Đang chuyển tới chi tiết phiếu biến động...
      </div>
    );
  }

  return (
    <section className="mx-auto max-w-xl rounded-lg border border-slate-200 bg-white p-8 text-center">
      <h1 className="text-lg font-semibold text-slate-900">
        Không tìm thấy phiếu biến động
      </h1>
      <p className="mt-2 text-sm text-slate-500">
        Phiếu không tồn tại hoặc tài khoản không có quyền truy cập.
      </p>
      <Link
        href="/movements?tab=documents"
        className="mt-4 inline-flex rounded-md bg-[#2563EB] px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
      >
        Về danh sách phiếu biến động
      </Link>
    </section>
  );
}

function Inner() {
  const params = useParams<{ id: string }>();
  return (
    <AssetLayout>
      <MovementDocumentRedirectContent id={params.id} />
    </AssetLayout>
  );
}

export default function MovementDocumentDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F5F7FA] p-8 text-center text-sm text-slate-500">
          Đang tải phiếu biến động...
        </div>
      }
    >
      <Inner />
    </Suspense>
  );
}
