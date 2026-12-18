"use client";

export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-xs flex-col justify-center pb-[18dvh]">
      <h1 className="text-2xl font-semibold tracking-tight">화면을 불러오지 못했어요</h1>
      <p className="mt-3 text-soft">저장된 내용은 그대로 있어요. 잠시 후 다시 시도해 주세요.</p>
      <button onClick={() => retry()} className="btn mt-8 h-11 bg-ink text-base text-paper">다시 시도</button>
    </main>
  );
}
