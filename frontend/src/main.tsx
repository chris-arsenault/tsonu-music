import React from 'react';
import ReactDOM from 'react-dom/client';
import './App.css';
import App from './App';
import { initializeRum } from './player-analytics';

void initializeRum();

// Admin sign-in returns to the site root. Finish it and restore the admin page
// before the app reads the address; public pages never load the sign-in code.
async function finishAdminSignIn(): Promise<void> {
    const params = new URLSearchParams(window.location.search);
    if (!params.has('code') || !params.has('state')) {
        return;
    }

    const { finishSignIn } = await import('./auth');
    await finishSignIn();
}

void finishAdminSignIn()
    .catch((error: unknown) => console.error('Sign-in failed:', error))
    .finally(() => {
        const root = ReactDOM.createRoot(document.getElementById('root')!);
        root.render(
            <React.StrictMode>
                <App />
            </React.StrictMode>
        );
    });
