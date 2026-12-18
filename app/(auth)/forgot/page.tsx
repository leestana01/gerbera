import type { Metadata } from "next";
import { ForgotForm } from "@/components/auth-forms";

export const metadata: Metadata = { title: "비밀번호 다시 정하기" };

export default function Page() {
  return <ForgotForm />;
}
