import {
  AiProviderError,
  type AiProvider,
  type JsonRequest,
} from '../../src/modules/assistant/ai-provider.js';

/**
 * A stand-in for the AI provider. It records each request and answers with
 * whatever the test sets, so the assistant is tested without the network.
 */
export class FakeAi implements AiProvider {
  readonly label = 'fake';
  requests: JsonRequest[] = [];
  /** What the next requests return. A function sees the request. */
  answer: unknown | ((request: JsonRequest) => unknown) = { reply: 'Done.', changes: [] };
  /** When set, requests throw this instead. */
  failWith: AiProviderError | null = null;

  reset(): void {
    this.requests = [];
    this.answer = { reply: 'Done.', changes: [] };
    this.failWith = null;
  }

  /** The household details the last request carried, parsed back out of its input. */
  lastHousehold(): Record<string, unknown> {
    const input = this.requests.at(-1)?.input ?? '';
    return JSON.parse(input.slice(0, input.indexOf('\n\n<conversation>'))) as Record<
      string,
      unknown
    >;
  }

  async generateJson(request: JsonRequest): Promise<unknown> {
    this.requests.push(request);
    if (this.failWith) throw this.failWith;
    return typeof this.answer === 'function' ? this.answer(request) : this.answer;
  }
}
