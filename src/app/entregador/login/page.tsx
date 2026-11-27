import { Suspense } from "react";
import { CourierLoginForm } from "@/components/courier/courier-login-form";

export const dynamic = "force-dynamic";

export default function CourierLoginPage() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-zinc-950 px-4 py-8">
      <Suspense
        fallback={<div className="text-sm text-zinc-400">Carregando...</div>}
      >
        <CourierLoginForm />
      </Suspense>
    </div>
  );
}
