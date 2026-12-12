import {
  followupProblem,
  incidentIdPattern,
} from "@/lib/server/checkout/delivery-incident";
import {
  checkDeliveryIncident,
  FollowupRetry,
} from "@/lib/server/checkout/delivery-followup";
import {
  followupQueue,
  followupTopic,
} from "@/lib/server/checkout/followup-queue";

export const maxDuration = 60;
export const POST: (request: Request) => Promise<Response> =
  followupQueue.handleCallback(
    async (message: { id?: unknown }, metadata) => {
      if (
        metadata.topicName !== followupTopic ||
        typeof message?.id !== "string" ||
        !incidentIdPattern.test(message.id)
      )
        return;
      try {
        await checkDeliveryIncident(message.id);
      } catch (error) {
        if (error instanceof FollowupRetry) throw error;
        followupProblem(message.id, "check_unavailable");
        throw new FollowupRetry(
          Math.min(300, 30 * 2 ** Math.min(metadata.deliveryCount, 4)),
        );
      }
    },
    {
      retry: (error) => ({
        afterSeconds: error instanceof FollowupRetry ? error.seconds : 60,
      }),
    },
  );
