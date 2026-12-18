import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-xs flex-col justify-center pb-[18dvh]">
      <h1 className="text-2xl font-semibold tracking-tight">없는 페이지예요</h1>
      <p className="mt-3 text-soft">주소가 바뀌었거나 잘못 입력되었을 수 있어요.</p>
      <Link href="/" className="btn mt-8 h-11 bg-ink text-base text-paper">처음으로</Link>
    </main>
  );
}
