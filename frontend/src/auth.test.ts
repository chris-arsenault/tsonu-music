import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const users = vi.hoisted(() => ({
    signinRedirectCallback: vi.fn(),
    signinRedirect: vi.fn(async () => undefined),
    signinSilent: vi.fn(),
    getUser: vi.fn(),
    removeUser: vi.fn(async () => undefined),
    settings: undefined as unknown,
}));

vi.mock('oidc-client-ts', () => ({
    UserManager: vi.fn(function (settings: unknown) {
        users.settings = settings;
        return users;
    }),
    WebStorageStateStore: vi.fn(),
}));

vi.mock('./runtime-config', () => ({
    getRuntimeConfig: () => ({
        authIssuer: 'https://issuer.example/pool',
        authDomain: 'auth.example',
        cognitoClientId: 'client-id',
    }),
}));

import { finishSignIn, getAccessToken, signIn, signOut } from './auth';

const browser = {
    location: {
        origin: 'https://music.ahara.io',
        pathname: '/',
        search: '',
        assign: vi.fn(),
    },
    history: { replaceState: vi.fn() },
    localStorage: {},
};

beforeEach(() => {
    browser.location.pathname = '/';
    browser.location.search = '';
    vi.stubGlobal('window', browser);
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
});

describe('managed login', () => {
    test('sends the current admin page as sign-in state and this hostname root as callback', async () => {
        browser.location.pathname = '/admin/songs';
        browser.location.search = '?id=7';

        await signIn();

        expect(users.signinRedirect).toHaveBeenCalledWith({ state: '/admin/songs?id=7' });
        expect(users.settings).toMatchObject({
            authority: 'https://issuer.example/pool',
            client_id: 'client-id',
            redirect_uri: 'https://music.ahara.io/',
            response_type: 'code',
        });
    });

    test('returns to the admin page sign-in started on', async () => {
        users.signinRedirectCallback.mockResolvedValue({ state: '/admin/releases' });

        await finishSignIn();

        expect(browser.history.replaceState).toHaveBeenCalledWith(null, '', '/admin/releases');
    });

    test('drops the code from the address when the exchange fails', async () => {
        users.signinRedirectCallback.mockRejectedValue(new Error('invalid_grant'));

        await expect(finishSignIn()).rejects.toThrow('invalid_grant');
        expect(browser.history.replaceState).toHaveBeenCalledWith(null, '', '/');
    });

    test('sends the access token, renewing an expired one', async () => {
        users.getUser.mockResolvedValue({ expired: true, access_token: 'old' });
        users.signinSilent.mockResolvedValue({ expired: false, access_token: 'renewed' });

        await expect(getAccessToken()).resolves.toBe('renewed');
    });

    test('treats a failed renewal as signed out', async () => {
        users.getUser.mockResolvedValue({ expired: true, access_token: 'old' });
        users.signinSilent.mockRejectedValue(new Error('invalid_grant'));

        await expect(getAccessToken()).resolves.toBeNull();
    });

    test('signs out of the pool session and returns to this hostname', async () => {
        await signOut();

        expect(users.removeUser).toHaveBeenCalled();
        const logout = new URL(browser.location.assign.mock.calls[0][0] as string);
        expect(logout.origin).toBe('https://auth.example');
        expect(logout.pathname).toBe('/logout');
        expect(logout.searchParams.get('client_id')).toBe('client-id');
        expect(logout.searchParams.get('logout_uri')).toBe('https://music.ahara.io/');
    });
});
