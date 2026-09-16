import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { TrackDetailNotes } from './TrackDetailNotes';

test('keeps overview and narrative together, with production in a second tab', () => {
    const html = renderToStaticMarkup(<TrackDetailNotes items={[
        { key: 'description', label: 'Overview', text: 'A short introduction.' },
        { key: 'narrative', label: 'Narrative', text: 'First paragraph.\n\nSecond paragraph.' },
        { key: 'production', label: 'Production', text: 'Recording and orchestration notes.' },
    ]} />);
    expect(html.match(/role="tab"/g)).toHaveLength(2);
    expect(html).toMatch(/role="tab" aria-selected="true"[^>]*>Narrative/);
    expect(html).toMatch(/role="tab" aria-selected="false"[^>]*>Production/);
    const panels = html.split('role="tabpanel"');
    expect(panels[1]).toContain('A short introduction.');
    expect(panels[1]).toContain('First paragraph.\n\nSecond paragraph.');
    expect(panels[1]).not.toContain('hidden=""');
    expect(panels[2]).toContain('hidden=""');
    expect(panels[2]).toContain('Recording and orchestration notes.');
});

test('a production-only track opens its notes without an empty narrative tab', () => {
    const html = renderToStaticMarkup(<TrackDetailNotes items={[
        { key: 'production', label: 'Production', text: 'Production only.' },
    ]} />);
    expect(html).not.toContain('role="tablist"');
    expect(html).not.toContain('hidden=""');
    expect(html).toContain('Production only.');
    expect(html).toContain('role="region"');
});

test('overview-only content remains available and empty notes render nothing', () => {
    const html = renderToStaticMarkup(<TrackDetailNotes items={[
        { key: 'description', label: 'Overview', text: 'Overview only.' },
    ]} />);
    expect(html).toContain('>Overview</h3>');
    expect(html).toContain('Overview only.');
    expect(renderToStaticMarkup(<TrackDetailNotes items={[]} />)).toBe('');
});
