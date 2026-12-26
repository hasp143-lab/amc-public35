import assert from 'assert';
import { handleSetOfficerPassword, AUTHORIZED_ADMIN_UID, OFFICER_UID, OFFICER_EMAIL } from './functions/src/index';
import type { Request, Response } from 'express';

describe('AMC Public 35 Security and Cloud Function Tests', () => {
  it('Cloud Function handleSetOfficerPassword rejects unauthenticated or missing token', async () => {
    let statusCode = 0;
    let jsonResponse: unknown = null;

    const req = {
      method: 'POST',
      headers: {},
      body: { password: 'newSecurePassword123' },
    } as unknown as Request;

    const res = {
      set: () => {},
      status: (code: number) => {
        statusCode = code;
        return {
          json: (data: unknown) => {
            jsonResponse = data;
          },
          send: () => {},
        };
      },
    } as unknown as Response;

    await handleSetOfficerPassword(req, res);
    assert.strictEqual(statusCode, 401, 'Expected 401 Unauthorized for missing token');
  });

  it('Cloud Function handleSetOfficerPassword rejects non-admin token with 403', async () => {
    let statusCode = 0;
    let jsonResponse: unknown = null;

    const req = {
      method: 'POST',
      headers: { authorization: 'Bearer valid_non_admin_token' },
      body: { password: 'newSecurePassword123' },
    } as unknown as Request;

    const res = {
      set: () => {},
      status: (code: number) => {
        statusCode = code;
        return {
          json: (data: unknown) => {
            jsonResponse = data;
          },
          send: () => {},
        };
      },
    } as unknown as Response;

    const mockAuth = {
      verifyIdToken: async () => ({ uid: 'SOME_RANDOM_UID', email: 'random@amc.gov.lk' }),
      updateUser: async () => {},
      getUser: async () => ({ uid: OFFICER_UID }),
      createUser: async () => {},
    };

    await handleSetOfficerPassword(req, res, mockAuth);
    assert.strictEqual(statusCode, 403, 'Expected 403 Forbidden for non-admin caller');
  });

  it('Cloud Function handleSetOfficerPassword succeeds with valid Admin token', async () => {
    let statusCode = 0;
    let jsonResponse: any = null;

    const req = {
      method: 'POST',
      headers: { authorization: 'Bearer valid_admin_token' },
      body: { password: 'newSecurePassword123' },
    } as unknown as Request;

    const res = {
      set: () => {},
      status: (code: number) => {
        statusCode = code;
        return {
          json: (data: unknown) => {
            jsonResponse = data;
          },
          send: () => {},
        };
      },
    } as unknown as Response;

    const mockAuth = {
      verifyIdToken: async () => ({ uid: AUTHORIZED_ADMIN_UID, email: 'samantha@amc-public35.local' }),
      updateUser: async (uid: string, props: { password?: string }) => {
        assert.strictEqual(uid, OFFICER_UID);
        assert.strictEqual(props.password, 'newSecurePassword123');
      },
      getUser: async () => ({ uid: OFFICER_UID }),
      createUser: async () => {},
    };

    await handleSetOfficerPassword(req, res, mockAuth);
    assert.strictEqual(statusCode, 200, 'Expected 200 OK when Admin updates Officer password');
    assert.strictEqual(jsonResponse?.success, true);
  });
});
