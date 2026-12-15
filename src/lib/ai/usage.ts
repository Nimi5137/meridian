import 'server-only';
import type { Adapter, Provider, Task } from './service';
import { adminClient } from '@/lib/supabase/admin';

type UsageTask = Extract<Task, 'extraction' | 'matching' | 'cv' | 'cover_letter' | 'interview' | 'career' | 'email'> | 'readiness';
type Configured = { adapter: Adapter; provider: Provider; model: string };

const MAX_INPUT_CHARACTERS = 100_000;
const MAX_OUTPUT_TOKENS = 8_192;
const DEFAULT_OUTPUT_TOKENS = 2_048;

const validTokens = (value: unknown): number | null =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 100_000_000
    ? value
    : null;

/** Server-only, database-atomic spend reservation around one provider attempt. */
export async function trackedAdapter(
  userId: string,
  task: UsageTask,
  configured: Configured,
): Promise<Adapter> {
  if (!userId) throw new Error('Authenticated user is required for AI usage accounting.');
  const admin = adminClient();

  return {
    capabilities: configured.adapter.capabilities,
    async generate(request) {
      if (used) throw new Error('AI usage reservation already used');
      used = true;
      const inputCharacters = request.system.length + request.prompt.length;
      if (inputCharacters < 1 || inputCharacters > MAX_INPUT_CHARACTERS) {
        throw new Error('AI request exceeds the configured input reservation limit.');
      }

      const requestedOutput = request.maxTokens ?? DEFAULT_OUTPUT_TOKENS;
      if (!Number.isSafeInteger(requestedOutput) || requestedOutput < 1) {
        throw new Error('AI output token limit is invalid.');
      }
      const outputTokensMax = Math.min(requestedOutput, MAX_OUTPUT_TOKENS);
      const inputTokensEstimate = Math.max(1, inputCharacters);

      const started = await admin.rpc('reserve_ai_usage', {
        p_user_id: userId,
        p_task: task,
        p_provider: configured.provider,
        p_model: configured.model,
        p_input_tokens_estimate: inputTokensEstimate,
        p_output_tokens_max: outputTokensMax,
      });
      if (started.error || typeof started.data !== 'string') {
        throw new Error('AI spend cap or request limit reached, or usage reservation is unavailable.');
      }

      const reservationId = started.data;
      let used = false;
      const finish = async (success: boolean, input: unknown, output: unknown) => {
        const inputTokens = success ? validTokens(input) ?? inputTokensEstimate : null;
        const outputTokens = success ? validTokens(output) ?? outputTokensMax : null;
        try {
          const result = await admin.rpc('finish_ai_usage_for_user', {
            p_user_id: userId,
            p_id: reservationId,
            p_success: success,
            p_input: inputTokens,
            p_output: outputTokens,
          });
          if (result.error || result.data !== true) throw new Error('AI usage completion could not be recorded');
        } catch {
          throw new Error('AI usage completion could not be recorded; provider output has been withheld.');
        }
      };

      let result;
      try {
        result = await configured.adapter.generate({ ...request, maxTokens: outputTokensMax });
      } catch (error) {
        try {
          // Failed attempts retain their reservation until expiry because the
          // provider may still have incurred input-side charges.
          await finish(false, null, null);
        } catch {
          // Preserve the provider error; no provider output is returned.
        }
        throw error;
      }

      await finish(true, result.inputTokens, result.outputTokens);
      return result;
    },
  };
}
