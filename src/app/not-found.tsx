import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[430px] flex-col items-center justify-center bg-[#F7F6F2] px-6 text-center">
      <h1 className="text-2xl font-extrabold text-zinc-900">
        Página não encontrada
      </h1>
      <p className="mt-2 text-sm text-zinc-600">
        O endereço acessado não existe ou foi movido.
      </p>
      <Link
        href="/"
        className="mt-6 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#D92332] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:brightness-95"
      >
        Voltar ao cardápio
      </Link>
    </div>
  );
}
