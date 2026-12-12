import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { signIn } from '../auth';

// The pool's managed login pages take the password and the authenticator code
// (or its first-time enrollment), then return here signed in.
export function Login() {
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);

    function handleSignIn(): void {
        setError('');
        setLoading(true);
        signIn().catch((caught: unknown) => {
            setError(caught instanceof Error ? caught.message : String(caught));
            setLoading(false);
        });
    }

    return (
        <main className="admin-login-shell">
            <div className="admin-login-form">
                <div className="admin-login-form__header">
                    <KeyRound aria-hidden="true" />
                    <div>
                        <p className="admin-kicker">Admin</p>
                        <h1>Tsonu Login</h1>
                    </div>
                </div>
                {error ? <div className="admin-alert admin-alert--error">{error}</div> : null}
                <button
                    className="admin-button admin-button--primary"
                    type="button"
                    disabled={loading}
                    onClick={handleSignIn}
                >
                    <KeyRound aria-hidden="true" />
                    {loading ? 'Working' : 'Sign In'}
                </button>
            </div>
        </main>
    );
}
