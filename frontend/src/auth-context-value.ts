import { createContext } from 'react';

export type AuthStatus = 'loading' | 'authed' | 'unauthed';

export interface AuthContextValue {
    status: AuthStatus;
    signOut: () => void;
}

export const AuthContext = createContext<AuthContextValue | undefined>(undefined);
