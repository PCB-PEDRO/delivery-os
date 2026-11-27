import { Suspense } from "react";
import { AdminLoginForm } from "@/components/admin/login-form";

export const dynamic = "force-dynamic";

export default function AdminLoginPage() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-[#F4F5F7] px-4 py-10">
      <Suspense fallback={<div className="text-sm text-gray-500">Carregando...</div>}>
        <AdminLoginForm />
      </Suspense>
    </div>
  );
}
