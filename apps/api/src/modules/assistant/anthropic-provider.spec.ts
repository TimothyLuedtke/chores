import Anthropic from '@anthropic-ai/sdk';
import { toProviderError } from './anthropic-provider.js';

/** An error as the SDK raises it for an HTTP status and Anthropic's error body. */
const apiError = (status: number, type: string, message: string) =>
  Anthropic.APIError.generate(
    status,
    { type: 'error', error: { type, message } },
    undefined,
    new Headers(),
  );

describe('Anthropic errors', () => {
  it('keeps Anthropic’s reason when it turns a request down, such as an empty balance', () => {
    const error = toProviderError(
      apiError(
        400,
        'invalid_request_error',
        'Your credit balance is too low to access the Anthropic API.',
      ),
    );
    expect(error.kind).toBe('REJECTED');
    expect(error.message).toBe(
      'Anthropic turned the request down: invalid_request_error: Your credit balance is too low to access the Anthropic API.',
    );
    expect(toProviderError(apiError(404, 'not_found_error', 'model: claude-made-up')).kind).toBe(
      'REJECTED',
    );
  });

  it('sorts key problems, busy periods, and the rest', () => {
    expect(toProviderError(apiError(401, 'authentication_error', 'invalid x-api-key')).kind).toBe(
      'AUTH',
    );
    expect(toProviderError(apiError(429, 'rate_limit_error', 'slow down')).kind).toBe('TRANSIENT');
    expect(toProviderError(apiError(529, 'overloaded_error', 'Overloaded')).kind).toBe('TRANSIENT');
    expect(toProviderError(new Anthropic.APIConnectionError({ message: 'offline' })).kind).toBe(
      'TRANSIENT',
    );
    expect(toProviderError(new Error('surprise'))).toMatchObject({
      kind: 'OTHER',
      message: 'surprise',
    });
  });
});
