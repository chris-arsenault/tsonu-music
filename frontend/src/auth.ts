import { UserManager, WebStorageStateStore, type User } from 'oidc-client-ts';
import { getRuntimeConfig } from './runtime-config';

// Admin sign-in runs on the shared Ahara pool's managed login pages, so one
// sign-in (and its MFA) covers every Ahara app. The admin API receives the
// access token so the ALB can verify `ahara_apps`. The pool redirects back to
// the site root of whichever hostname the admin is on.

let manager: UserManager | undefined;

function siteRoot(): string {
    return `${window.location.origin}/`;
}

function userManager(): UserManager {
    const config = getRuntimeConfig();
    if (!config.authIssuer || !config.authDomain || !config.cognitoClientId) {
        throw new Error('Missing sign-in configuration.');
    }

    manager ??= new UserManager({
        authority: config.authIssuer,
        client_id: config.cognitoClientId,
        redirect_uri: siteRoot(),
        response_type: 'code',
        scope: 'openid email profile',
        userStore: new WebStorageStateStore({ store: window.localStorage }),
        automaticSilentRenew: true,
    });
    return manager;
}

/**
 * Finishes a redirect back from the sign-in page and puts the address back to
 * the admin page sign-in started on. main.tsx runs it before the app reads
 * the address.
 */
export async function finishSignIn(): Promise<void> {
    let returnTo = '/';
    try {
        const user = await userManager().signinRedirectCallback();
        if (typeof user.state === 'string' && user.state.startsWith('/')) {
            returnTo = user.state;
        }
    } finally {
        window.history.replaceState(null, '', returnTo);
    }
}

/** The stored user, renewed through its refresh token when it has expired. */
export async function loadUser(): Promise<User | null> {
    const users = userManager();
    const user = await users.getUser();
    if (!user || !user.expired) {
        return user;
    }

    return users.signinSilent().catch(() => null);
}

export function signIn(): Promise<void> {
    return userManager().signinRedirect({
        state: `${window.location.pathname}${window.location.search}`,
    });
}

export async function signOut(): Promise<void> {
    await userManager().removeUser();
    const config = getRuntimeConfig();
    const logout = new URL(`https://${config.authDomain}/logout`);
    logout.searchParams.set('client_id', config.cognitoClientId ?? '');
    logout.searchParams.set('logout_uri', siteRoot());
    window.location.assign(logout.toString());
}

export function onUserChanged(listener: (user: User | null) => void): () => void {
    const users = userManager();
    const loaded = (user: User) => listener(user);
    const removed = () => listener(null);
    users.events.addUserLoaded(loaded);
    users.events.addUserUnloaded(removed);
    users.events.addSilentRenewError(removed);
    return () => {
        users.events.removeUserLoaded(loaded);
        users.events.removeUserUnloaded(removed);
        users.events.removeSilentRenewError(removed);
    };
}

export async function getAccessToken(): Promise<string | null> {
    const user = await loadUser();
    return user?.access_token ?? null;
}
