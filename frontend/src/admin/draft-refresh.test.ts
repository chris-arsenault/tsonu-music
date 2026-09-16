import { expect, test } from 'vitest';
import { refreshedDraftRevision } from './draft-refresh';
import { newDraftSong, newDraftRelease, newRecording, stableId } from './admin-helpers';
import type { StableId } from '../catalog/media-catalog';

test('encode refresh advances revision while preserving an unsaved rename', () => {
    const previous = { ...newDraftSong(stableId('song', 'test')), revision: 1 };
    previous.recordings = [newRecording(previous)];
    const edited = { ...previous, title: 'Final Name' };
    const incoming = { ...previous, revision: 2, updatedAt: '2026-09-16T00:00:00Z' };
    incoming.recordings = previous.recordings.map((recording) => ({ ...recording, durationSeconds: 123, encodeJobIds: ['job_test' as StableId] }));
    expect(refreshedDraftRevision(edited, previous, incoming)).toBe(2);
    expect(edited.title).toBe('Final Name');
});

test('a remote rename stays a conflict even after a later encode refresh', () => {
    const previous = { ...newDraftSong(stableId('song', 'test')), revision: 1 };
    const renamed = { ...previous, title: 'Remote Rename', revision: 2 };
    expect(refreshedDraftRevision(previous, previous, renamed)).toBe(1);
    expect(refreshedDraftRevision(previous, renamed, { ...renamed, revision: 3 })).toBe(1);
});

test('publication refresh advances revision but renamed tracklists do not', () => {
    const previous = { ...newDraftRelease(stableId('release', 'test')), revision: 1 };
    const edited = { ...previous, description: 'Unsaved note' };
    const published = { ...previous, revision: 2, publishState: 'published' as const };
    expect(refreshedDraftRevision(edited, previous, published)).toBe(2);
    const renamed = { ...published, revision: 3, title: 'Someone else edited this' };
    expect(refreshedDraftRevision(edited, previous, renamed)).toBe(1);
});
