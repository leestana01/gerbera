import { Suspense } from "react";
import { Logo } from "@/components/icons";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-xs flex-col justify-center pt-8 pb-[14dvh]">
      <div className="mb-10"><Logo size={32} /></div>
      <Suspense>{children}</Suspense>
    </main>
  );
}
