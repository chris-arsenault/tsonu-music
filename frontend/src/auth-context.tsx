import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { loadUser, onUserChanged, signOut as endSession } from './auth';
import { AuthContext, type AuthStatus } from './auth-context-value';

export function AuthProvider({ children }: Readonly<{ children: ReactNode }>) {
    const [status, setStatus] = useState<AuthStatus>('loading');

    useEffect(() => {
        let mounted = true;
        const apply = (user: unknown) => {
            if (mounted) {
                setStatus(user ? 'authed' : 'unauthed');
            }
        };

        loadUser()
            .then(apply)
            .catch(() => apply(null));
        let unsubscribe = () => {};
        try {
            unsubscribe = onUserChanged(apply);
        } catch {
            // Missing sign-in configuration; loadUser reports it as signed out.
        }

        return () => {
            mounted = false;
            unsubscribe();
        };
    }, []);

    const signOut = useCallback(() => {
        setStatus('unauthed');
        endSession().catch((error: unknown) => console.error('Sign out failed:', error));
    }, []);

    const value = useMemo(() => ({ status, signOut }), [status, signOut]);

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
