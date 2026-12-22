import { PluggyClient, PluggyError } from '../pluggy/pluggy.client';

const credentials = { clientId: 'client-id', clientSecret: 'client-secret' };

describe('PluggyClient', () => {
  const originalFetch = global.fetch;
  const fetchMock = jest.fn();
  const reply = (status: number, body: unknown = {}) => ({
    ok: status < 400,
    status,
    json: async () => body,
  });
  const urls = () => fetchMock.mock.calls.map(([url]) => String(url));

  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock;
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  const openSession = () => {
    fetchMock.mockResolvedValueOnce(reply(200, { apiKey: 'api-key' }));
    return new PluggyClient().authenticate(credentials);
  };
  const failure = async (action: Promise<unknown>): Promise<PluggyError> => {
    const error = await action.then(
      () => null,
      (reason: unknown) => reason,
    );
    expect(error).toBeInstanceOf(PluggyError);
    return error as PluggyError;
  };

  it('authenticates once and sends the key only in the header', async () => {
    const session = await openSession();
    fetchMock
      .mockResolvedValueOnce(reply(200, { status: 'UPDATED' }))
      .mockResolvedValueOnce(reply(200, { results: [{ id: 'account' }] }));

    await expect(session.getItem('item')).resolves.toEqual({ status: 'UPDATED' });
    await expect(session.getAccounts('item')).resolves.toEqual([{ id: 'account' }]);

    const [auth, item, accounts] = fetchMock.mock.calls;
    expect(auth[1]).toMatchObject({ method: 'POST', body: JSON.stringify(credentials) });
    expect(item[1].headers).toMatchObject({ 'X-API-KEY': 'api-key' });
    expect(accounts[1].headers).toMatchObject({ 'X-API-KEY': 'api-key' });
    expect(urls()).toEqual([
      'https://api.pluggy.ai/auth',
      'https://api.pluggy.ai/items/item',
      'https://api.pluggy.ai/accounts?itemId=item',
    ]);
  });

  it('follows every page', async () => {
    const session = await openSession();
    fetchMock
      .mockResolvedValueOnce(
        reply(200, { results: [{ id: '1' }], next: '?accountId=a&after=x%3D' }),
      )
      .mockResolvedValueOnce(reply(200, { results: [{ id: '2' }], next: null }));

    await expect(session.getTransactions('a', '2026-10-23')).resolves.toEqual([
      { id: '1' },
      { id: '2' },
    ]);
    expect(urls().slice(1)).toEqual([
      'https://api.pluggy.ai/v2/transactions?accountId=a&dateFrom=2026-10-23',
      'https://api.pluggy.ai/v2/transactions?accountId=a&after=x%3D',
    ]);
  });

  it('stops when the cursor repeats', async () => {
    const session = await openSession();
    fetchMock.mockResolvedValue(reply(200, { results: [{ id: '1' }], next: '?after=x' }));

    expect((await failure(session.getTransactions('a', '2026-10-23'))).code).toBe('UNAVAILABLE');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('refuses a cursor that is not a query string', async () => {
    const session = await openSession();
    fetchMock.mockResolvedValue(reply(200, { results: [], next: '.evil.example/' }));

    expect((await failure(session.getTransactions('a', '2026-10-23'))).code).toBe('UNAVAILABLE');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    [400, 'KEYS_REJECTED'],
    [401, 'KEYS_REJECTED'],
    [403, 'KEYS_REJECTED'],
    [429, 'UNAVAILABLE'],
    [500, 'UNAVAILABLE'],
  ])('maps /auth %d to %s', async (status, code) => {
    fetchMock.mockResolvedValue(reply(status));

    expect((await failure(new PluggyClient().authenticate(credentials))).code).toBe(code);
  });

  it.each([
    [400, 'ITEM_NOT_FOUND'],
    [403, 'ITEM_NOT_FOUND'],
    [404, 'ITEM_NOT_FOUND'],
    [500, 'UNAVAILABLE'],
  ])('maps /items %d to %s', async (status, code) => {
    const session = await openSession();
    fetchMock.mockResolvedValue(reply(status));

    expect((await failure(session.getItem('item'))).code).toBe(code);
  });

  it('maps network failure, timeout and an unreadable answer', async () => {
    const session = await openSession();
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    expect((await failure(session.getItem('item'))).code).toBe('UNAVAILABLE');

    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError('Unexpected token');
      },
    });
    expect((await failure(session.getItem('item'))).code).toBe('UNAVAILABLE');
    expect(fetchMock.mock.calls[1][1].signal).toBeInstanceOf(AbortSignal);
  });

  it('never puts credentials or ids in the error message', async () => {
    const session = await openSession();
    fetchMock.mockRejectedValue(new Error('api-key client-secret item-123'));

    const error = await failure(session.getItem('item-123'));

    expect(`${error.message} ${error.stack}`).not.toMatch(/api-key|client-secret|item-123/);
  });

  it('reads every page of the investments', async () => {
    const session = await openSession();
    fetchMock
      .mockResolvedValueOnce(reply(200, { results: [{ id: 'a' }], page: 1, totalPages: 2 }))
      .mockResolvedValueOnce(reply(200, { results: [{ id: 'b' }], page: 2, totalPages: 2 }));

    await expect(session.getInvestments('item')).resolves.toEqual([{ id: 'a' }, { id: 'b' }]);
    expect(urls().slice(1)).toEqual([
      'https://api.pluggy.ai/investments?itemId=item&page=1',
      'https://api.pluggy.ai/investments?itemId=item&page=2',
    ]);
  });
});
