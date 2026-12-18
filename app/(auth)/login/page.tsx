import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { LoginForm } from "@/components/auth-forms";
import { currentUser } from "@/lib/server/session";

export const metadata: Metadata = { title: "로그인" };

async function Guest() {
  if (await currentUser()) redirect("/");
  return <LoginForm />;
}

export default function Page() {
  return (
    <Suspense>
      <Guest />
    </Suspense>
  );
}
