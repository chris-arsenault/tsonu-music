import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { SongPage, TrackPage } from './CatalogPages';

const harness = vi.hoisted(() => ({
    effects: [] as Array<() => void | (() => void)>,
    state: undefined as unknown,
    setState: vi.fn(),
    navigate: vi.fn(),
}));

vi.mock('react', async (importOriginal) => {
    const react = await importOriginal<typeof import('react')>();
    return {
        ...react,
        useEffect: (effect: () => void | (() => void)) => { harness.effects.push(effect); },
        useState: (initial: unknown) => [harness.state ?? initial, harness.setState],
    };
});
vi.mock('./MusicPlayerContext', () => ({
    useMusicPlayer: () => ({ catalogApiBaseUrl: 'https://catalog.test', catalog: { releases: [] } }),
    formatTime: () => '3:00',
}));
vi.mock('./routes', async (importOriginal) => ({
    ...await importOriginal<typeof import('./routes')>(),
    navigateTo: harness.navigate,
}));
vi.mock('../document-metadata', () => ({ useDocumentMetadata: vi.fn() }));
vi.mock('../player-analytics', () => ({ recordReleaseView: vi.fn(), recordTrackImpression: vi.fn() }));

beforeEach(() => {
    harness.effects = [];
    harness.state = undefined;
    vi.clearAllMocks();
});
afterEach(() => { vi.unstubAllGlobals(); });

async function runEffects() {
    const cleanup = harness.effects.map((effect) => effect());
    await new Promise((resolve) => setTimeout(resolve, 0));
    return () => cleanup.forEach((dispose) => dispose?.());
}

test('an obsolete song URL replaces the current history entry with home', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 404 })));
    renderToStaticMarkup(<SongPage slug="working-name" />);
    const cleanup = await runEffects();
    expect(harness.navigate).toHaveBeenCalledWith('/', { replace: true });
    cleanup();
});

test('server errors remain visible instead of redirecting listeners away', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 503 })));
    renderToStaticMarkup(<SongPage slug="final-name" />);
    const cleanup = await runEffects();
    expect(harness.navigate).not.toHaveBeenCalled();
    expect(harness.setState).toHaveBeenCalledWith(expect.objectContaining({ error: expect.stringContaining('503') }));
    cleanup();
});

test('an obsolete track URL falls back to its existing album', async () => {
    const release = { entityType: 'release', slug: 'album', tracks: [] };
    harness.state = { release, slug: 'album', loading: false };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(release))));
    renderToStaticMarkup(<TrackPage releaseSlug="album" trackSlug="working-name" />);
    const cleanup = await runEffects();
    expect(harness.navigate).toHaveBeenCalledWith('/releases/album', { replace: true });
    cleanup();
});

test('a missing album also falls back home', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 404 })));
    renderToStaticMarkup(<TrackPage releaseSlug="old-album" trackSlug="working-name" />);
    const cleanup = await runEffects();
    expect(harness.navigate).toHaveBeenCalledWith('/', { replace: true });
    cleanup();
});

test('a prior album response cannot redirect a newly selected track route', async () => {
    harness.state = { release: { slug: 'previous', tracks: [] }, slug: 'previous', loading: false };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ entityType: 'release', slug: 'next', tracks: [] }))));
    renderToStaticMarkup(<TrackPage releaseSlug="next" trackSlug="final-name" />);
    const cleanup = await runEffects();
    expect(harness.navigate).not.toHaveBeenCalled();
    cleanup();
});

test('an obsolete song response cannot redirect after leaving the page', async () => {
    let respond: (response: Response) => void = () => undefined;
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise<Response>((resolve) => { respond = resolve; })));
    renderToStaticMarkup(<SongPage slug="working-name" />);
    const cleanup = harness.effects.map((effect) => effect());
    cleanup.forEach((dispose) => dispose?.());
    respond(new Response('{}', { status: 404 }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(harness.navigate).not.toHaveBeenCalled();
});
