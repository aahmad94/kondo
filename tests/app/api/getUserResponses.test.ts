/**
 * @jest-environment node
 */
import { createMocks } from 'node-mocks-http';
import handler from '../../../pages/api/getUserResponses';
import { getAllUserResponsesByLanguage } from '../../../lib';
import { requirePagesSessionUser } from '../../../lib/user/session';

jest.mock('../../../lib', () => ({
  getAllUserResponsesByLanguage: jest.fn(),
}));

jest.mock('../../../lib/user/session', () => ({
  requirePagesSessionUser: jest.fn(),
}));

const getAllUserResponsesByLanguageMock = getAllUserResponsesByLanguage as jest.MockedFunction<
  typeof getAllUserResponsesByLanguage
>;
const requirePagesSessionUserMock = requirePagesSessionUser as jest.MockedFunction<
  typeof requirePagesSessionUser
>;

const emptyPage = {
  responses: [],
  totalCount: 0,
  hasMore: false,
};

describe('GET /api/getUserResponses', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    requirePagesSessionUserMock.mockResolvedValue('session-user');
    getAllUserResponsesByLanguageMock.mockResolvedValue(emptyPage);
  });

  it('returns 401 when there is no session', async () => {
    requirePagesSessionUserMock.mockImplementation(async (_req, res) => {
      res.status(401).json({ error: 'Unauthorized', message: 'Unauthorized' });
      return null;
    });

    const { req, res } = createMocks({ method: 'GET' });
    await handler(req, res);

    expect(res._getStatusCode()).toBe(401);
    expect(getAllUserResponsesByLanguageMock).not.toHaveBeenCalled();
  });

  it('defaults to page 1 and limit 20', async () => {
    const { req, res } = createMocks({ method: 'GET' });
    await handler(req, res);

    expect(getAllUserResponsesByLanguageMock).toHaveBeenCalledWith('session-user', 1, 20);
    expect(res._getStatusCode()).toBe(200);
    expect(res._getJSONData()).toEqual(emptyPage);
  });

  it('keeps a requested limit of 20', async () => {
    const { req, res } = createMocks({
      method: 'GET',
      query: { page: '2', limit: '20' },
    });
    await handler(req, res);

    expect(getAllUserResponsesByLanguageMock).toHaveBeenCalledWith('session-user', 2, 20);
  });

  it('caps limit at 50', async () => {
    const { req, res } = createMocks({
      method: 'GET',
      query: { limit: '500' },
    });
    await handler(req, res);

    expect(getAllUserResponsesByLanguageMock).toHaveBeenCalledWith('session-user', 1, 50);
    expect(res._getStatusCode()).toBe(200);
  });

  it('allows a requested limit of 50', async () => {
    const { req, res } = createMocks({
      method: 'GET',
      query: { limit: '50' },
    });
    await handler(req, res);

    expect(getAllUserResponsesByLanguageMock).toHaveBeenCalledWith('session-user', 1, 50);
  });
});
