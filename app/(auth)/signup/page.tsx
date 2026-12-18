import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SignupForm } from "@/components/auth-forms";
import { currentUser } from "@/lib/server/session";

export const metadata: Metadata = { title: "계정 만들기" };

async function Guest() {
  if (await currentUser()) redirect("/");
  return <SignupForm />;
}

export default function Page() {
  return (
    <Suspense>
      <Guest />
    </Suspense>
  );
}
