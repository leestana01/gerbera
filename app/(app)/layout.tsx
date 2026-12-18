import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { Shell } from "@/components/shell";
import { safeNext } from "@/lib/next-path";
import { getDb } from "@/lib/server/db";
import { currentUser } from "@/lib/server/session";
import { bootstrap } from "@/lib/server/store";

async function Gate({ children }: { children: ReactNode }) {
  const user = await currentUser();
  if (!user) {
    const here = safeNext((await headers()).get("x-gerbera-path"));
    redirect(here === "/" ? "/login" : `/login?next=${encodeURIComponent(here)}`);
  }
  return <Shell initial={await bootstrap(await getDb(), user)}>{children}</Shell>;
}

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<div className="h-dvh w-56 border-r border-line bg-side max-md:hidden" />}>
      <Gate>{children}</Gate>
    </Suspense>
  );
}
