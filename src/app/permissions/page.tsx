import type { Metadata } from "next";
import AssetLayout from "@/components/assets/AssetLayout";
import PermissionsPanel from "@/components/permissions/PermissionsPanel";

export const metadata: Metadata = { title: "Quản lý quyền | GTEL OTS" };

export default function PermissionsPage() {
  return <AssetLayout><PermissionsPanel /></AssetLayout>;
}
