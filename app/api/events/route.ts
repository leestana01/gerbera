import { bus, type ChangeEvent } from "@/lib/server/events";
import { route } from "@/lib/server/http";
import { requireUser } from "@/lib/server/session";

export const GET = route(async (request) => {
  const user = await requireUser();
  const encoder = new TextEncoder();
  let stop = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (text: string) => controller.enqueue(encoder.encode(text));
      const onChange = ({ scheduleId, audience, origin }: ChangeEvent) => {
        if (audience.includes(user.id)) send(`data: ${JSON.stringify({ scheduleId, origin })}\n\n`);
      };
      const heartbeat = setInterval(() => send(": ping\n\n"), 25_000);
      stop = () => {
        clearInterval(heartbeat);
        bus().off("change", onChange);
      };
      bus().on("change", onChange);
      send("retry: 3000\n\n");
      request.signal.addEventListener("abort", () => {
        stop();
        try {
          controller.close();
        } catch {
          // 이미 닫힌 스트림
        }
      });
    },
    cancel: () => stop(),
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      // no-transform: 압축 버퍼에 이벤트가 갇히지 않게 한다.
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
});
