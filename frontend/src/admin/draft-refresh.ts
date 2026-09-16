import type { DraftRelease, DraftSong } from './admin-types';

type Draft = DraftSong | DraftRelease;

function authoredContent(draft: Draft): string {
    const content = { ...draft };
    delete content.revision;
    delete content.updatedAt;
    if (content.entityType === 'draftSong') {
        content.recordings = content.recordings.map((recording) => {
            const authored = { ...recording };
            delete authored.sourceMaster;
            delete authored.encodeJobIds;
            delete authored.files;
            delete authored.durationSeconds;
            return authored;
        });
    } else {
        // The detail editor already adopts this server-owned publish state.
        content.publishState = 'draft';
    }
    return JSON.stringify(content, (_key, value: unknown) => {
        if (value && typeof value === 'object' && !Array.isArray(value)) {
            return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
        }
        return value;
    });
}

/** Advance past refreshed encode/publish state without accepting unseen edits. */
export function refreshedDraftRevision(current: Draft, previous: Draft | undefined, incoming: Draft): number | undefined {
    const incomingContent = authoredContent(incoming);
    if (authoredContent(current) === incomingContent) return incoming.revision;
    if (previous && current.revision === previous.revision && authoredContent(previous) === incomingContent) {
        return incoming.revision;
    }
    return current.revision;
}
