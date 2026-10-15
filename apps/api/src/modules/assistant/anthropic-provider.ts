import Anthropic from '@anthropic-ai/sdk';
import { AiProviderError, type AiProvider, type JsonRequest } from './ai-provider.js';

/** Fast and inexpensive, and reads schedules well. AI_MODEL picks another. */
export const ANTHROPIC_DEFAULT_MODEL = 'claude-haiku-5-5';

/** Claude, through Anthropic's API, with the answer held to the schema by structured outputs. */
export class AnthropicProvider implements AiProvider {
  readonly label: string;
  private readonly client: Anthropic;

  constructor(
    apiKey: string,
    private readonly model: string = ANTHROPIC_DEFAULT_MODEL,
  ) {
    this.label = `anthropic ${model}`;
    // Someone is waiting on the review screen, so give up well before the SDK's
    // ten-minute default. Rate limits and overloads are retried twice.
    this.client = new Anthropic({ apiKey, timeout: 60_000, maxRetries: 2 });
  }

  async generateJson(request: JsonRequest): Promise<unknown> {
    let response: Anthropic.Message;
    try {
      response = await this.client.messages.create({
        model: this.model,
        max_tokens: 16_000,
        system: [
          { type: 'text', text: request.instructions, cache_control: { type: 'ephemeral' } },
        ],
        messages: [{ role: 'user', content: request.input }],
        output_config: { format: { type: 'json_schema', schema: request.schema } },
      });
    } catch (error) {
      throw toProviderError(error);
    }

    if (response.stop_reason === 'refusal') {
      throw new AiProviderError('NO_ANSWER', 'The model declined to answer');
    }
    if (response.stop_reason === 'max_tokens') {
      throw new AiProviderError('NO_ANSWER', 'The answer was cut off');
    }
    const text = response.content
      .filter((block): block is Anthropic.TextBlock => block.type === 'text')
      .map((block) => block.text)
      .join('');
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new AiProviderError('NO_ANSWER', 'The answer was not JSON');
    }
  }
}

function toProviderError(error: unknown): AiProviderError {
  // Most specific first: the timeout and permission classes extend broader ones.
  if (error instanceof Anthropic.APIConnectionTimeoutError) {
    return new AiProviderError('TRANSIENT', 'The request to Anthropic timed out');
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return new AiProviderError('TRANSIENT', 'Could not reach Anthropic');
  }
  if (
    error instanceof Anthropic.AuthenticationError ||
    error instanceof Anthropic.PermissionDeniedError
  ) {
    return new AiProviderError('AUTH', `Anthropic refused the API key (${error.status})`);
  }
  if (error instanceof Anthropic.RateLimitError || error instanceof Anthropic.InternalServerError) {
    return new AiProviderError('TRANSIENT', `Anthropic is busy (${error.status})`);
  }
  if (error instanceof Anthropic.APIError) {
    // The message may quote the request, so only the status is kept.
    return new AiProviderError('OTHER', `Anthropic returned an error (${error.status})`);
  }
  return new AiProviderError('OTHER', error instanceof Error ? error.message : 'Unknown error');
}
