import { afterEach, beforeEach, vi } from 'vitest';
import { ApiError, api, errorMessage, setUnauthorizedHandler, withQuery } from './apiClient';

function respond(status: number, body?: unknown): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('withQuery', () => {
  it('leaves out empty values and joins lists with commas', () => {
    expect(withQuery('/chores')).toBe('/chores');
    expect(withQuery('/chores', { areaId: undefined, tagId: null, sort: '' })).toBe('/chores');
    expect(
      withQuery('/calendar', {
        from: '2026-10-01',
        showCompleted: true,
        areaIds: ['a', 'b'],
        tagIds: [],
        days: 7,
      }),
    ).toBe('/calendar?from=2026-10-01&showCompleted=true&areaIds=a%2Cb&days=7');
    expect(withQuery('/calendar', { showProjected: false })).toBe('/calendar?showProjected=false');
  });
});

describe('api', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
    setUnauthorizedHandler(null);
  });

  it('sends the header the API requires on every request, and JSON bodies', async () => {
    fetchMock.mockResolvedValue(respond(200, { ok: true }));
    await api.post('/chores', { name: 'Vacuum' });
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('/api/v1/chores');
    expect(init?.method).toBe('POST');
    expect(init?.credentials).toBe('same-origin');
    expect(init?.headers).toMatchObject({
      'X-Requested-With': 'fetch',
      'Content-Type': 'application/json',
    });
    expect(init?.body).toBe('{"name":"Vacuum"}');
  });

  it('returns the parsed body, or nothing for "no content"', async () => {
    fetchMock.mockResolvedValueOnce(respond(200, [{ id: '1' }]));
    await expect(api.get('/chores')).resolves.toEqual([{ id: '1' }]);
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(api.delete('/chores/1')).resolves.toBeUndefined();
  });

  it('turns an error response into an ApiError with its code and field messages', async () => {
    fetchMock.mockResolvedValue(
      respond(400, {
        statusCode: 400,
        code: 'VALIDATION_FAILED',
        message: 'Check the form',
        details: [{ field: 'name', message: 'Enter a name' }],
      }),
    );
    const error = await api.post('/chores', {}).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    const apiError = error as ApiError;
    expect(apiError.status).toBe(400);
    expect(apiError.code).toBe('VALIDATION_FAILED');
    expect(apiError.fieldMessage('name')).toBe('Enter a name');
    expect(apiError.fieldMessage('notes')).toBeUndefined();
    expect(errorMessage(apiError)).toBe('Check the form');
  });

  it('copes with an error that has no JSON body', async () => {
    fetchMock.mockResolvedValue(new Response('<html>Bad gateway</html>', { status: 502 }));
    const error = (await api.get('/chores').catch((e: unknown) => e)) as ApiError;
    expect(error.status).toBe(502);
    expect(error.code).toBe('INTERNAL_ERROR');
    expect(error.message).toBe('Something went wrong. Try again.');
  });

  it('reports being offline in plain words', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const error = (await api.get('/chores').catch((e: unknown) => e)) as ApiError;
    expect(error.status).toBe(0);
    expect(error.message).toMatch(/offline/);
  });

  it('tells the app when the session has ended, but not for a wrong password', async () => {
    const onUnauthorized = vi.fn();
    setUnauthorizedHandler(onUnauthorized);
    const body = { statusCode: 401, code: 'NOT_SIGNED_IN', message: 'Sign in to continue' };

    fetchMock.mockResolvedValueOnce(respond(401, body));
    await api.post('/auth/login', {}).catch(() => {});
    expect(onUnauthorized).not.toHaveBeenCalled();

    fetchMock.mockResolvedValueOnce(respond(401, body));
    await api.get('/chores').catch(() => {});
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });
});
