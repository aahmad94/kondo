import { Inngest } from 'inngest';
import { ensureDailySummariesForUser } from './summaryJob';

// Initialize the Inngest client
const inngest = new Inngest({ id: 'Kondo' });

// Worker function: process a single user summary (no emails)
export const buildDojoReportFunction = inngest.createFunction(
  {
    id: "build-dojo-report",
    triggers: [{ event: "generate.user.summary" }],
  },
  async ({ event, step }) => {
    const { userId } = event.data;
    try {
      console.log(`[Inngest] Generating summary for user ${userId}`);

      const data = await step.run("generate-summary", async () => {
        try {
          return await ensureDailySummariesForUser(userId);
        } catch (summaryError) {
          console.error(`[Inngest] Summary generation failed for user ${userId}:`, summaryError);
          throw summaryError;
        }
      });

      const { allResponses: responses } = data as { allResponses: unknown[]; createdAt: Date | null };
      console.log(`[Inngest] Successfully generated summary for user ${userId} with ${responses?.length || 0} responses`);

      return { success: true, userId, responsesCount: responses?.length || 0 };
    } catch (error) {
      console.error(`[Inngest] Error processing user ${userId}:`, error);

      // Don't throw - log error and schedule retry instead
      await step.sendEvent("retry.summary.generation", {
        name: "retry.summary.generation",
        data: { userId, attemptNumber: 1 }
      });

      return { success: false, userId, error: error instanceof Error ? error.message : String(error), willRetry: true };
    }
  }
);
