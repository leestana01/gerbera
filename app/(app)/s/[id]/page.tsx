import { Suspense } from "react";
import { BoardView } from "@/components/board-view";

export default function Page() {
  return (
    <Suspense>
      <BoardView />
    </Suspense>
  );
}
