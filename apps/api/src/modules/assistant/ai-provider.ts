/** The injection token for the AI provider. Null when none is configured. Tests swap in a fake. */
export const AI_PROVIDER = Symbol('AI_PROVIDER');

export interface JsonRequest {
  /** Standing instructions. The same for every request, so providers can cache them. */
  instructions: string;
  /** This request's household details and the person's words. */
  input: string;
  /** A JSON Schema the answer must follow. Every object lists all its keys as required. */
  schema: Record<string, unknown>;
}

/**
 * One AI model behind one interface. Every provider takes instructions and a
 * schema and returns the parsed JSON answer, so the rest of the app never
 * depends on a particular vendor. The answer is not trusted: the caller checks
 * every field.
 */
export interface AiProvider {
  /** For logs, for example "anthropic claude-haiku-5-5". */
  readonly label: string;
  generateJson(request: JsonRequest): Promise<unknown>;
}

export type AiErrorKind =
  /** The key was refused. Retrying will not help until the server's settings change. */
  | 'AUTH'
  /** Rate limit, overload, timeout, or a network error. Worth trying again later. */
  | 'TRANSIENT'
  /**
   * The provider turned the request down: no credit left, a model name it does
   * not know, or a request it will not take. Retrying will not help.
   */
  | 'REJECTED'
  /** The model declined, or its answer was cut off or was not the JSON asked for. */
  | 'NO_ANSWER'
  | 'OTHER';

export class AiProviderError extends Error {
  constructor(
    readonly kind: AiErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'AiProviderError';
  }
}
