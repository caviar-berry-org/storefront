import "server-only";
import { Queue } from "@vercel/queue";

export const followupQueue = new Queue({ routing: "follow" });
export const followupTopic = "checkout-delivery";

export async function enqueueFollowup(id: string, dueAt: number) {
  await followupQueue.send(
    followupTopic,
    { id },
    {
      delaySeconds: Math.max(0, Math.ceil((dueAt - Date.now()) / 1000)),
      retentionSeconds: 7200,
      idempotencyKey: id,
    },
  );
}
