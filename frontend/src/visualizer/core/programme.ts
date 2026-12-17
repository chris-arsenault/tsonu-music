import type { AuthoredScene } from './authored-scene';
import type { AudioFeatureBus } from './features';
import { createRng } from './random';
import type { Axes, Variation } from './variation';

export type Passage = 'opening' | 'answer';

export interface Composition {
    id: string;
    title: string;
    minimumSeconds: number;
    axes?: Axes;
    score(entropy: string, passage?: Passage, variation?: Variation): AuthoredScene;
}

export interface Selection {
    composition: Composition;
    remaining: readonly Composition[];
}

/** Hear each piece once before repeating one. A Lab selection starts a new cycle. */
export function selectComposition(
    catalogue: readonly Composition[],
    entropy: string,
    previous?: Selection,
    requested?: string,
    preferred?: string,
): Selection {
    const choices = requested || !previous?.remaining.length ? catalogue : previous.remaining;
    const requestedPiece = choices.find(piece => piece.id === requested);
    const alternatives = choices.filter(piece => piece !== previous?.composition);
    const composition = requestedPiece ?? alternatives.find(piece => piece.id === preferred)
        ?? createRng(entropy).pick(alternatives) ?? choices[0];
    return { composition, remaining: choices.filter(piece => piece !== composition) };
}

export interface ProgrammeState {
    generation: number;
    elapsed: number;
    passage: Passage;
}

export function startProgramme(generation: number): ProgrammeState {
    return { generation, elapsed: 0, passage: 'opening' };
}

export interface ProgrammeFrame {
    generation: number;
    deltaSeconds: number;
    minimumSeconds: number;
    held: boolean;
    reducedMotion?: boolean;
    features: AudioFeatureBus;
}

/** Give the motif time to develop. Wait for an accent, with a deadline for legato passages. */
export function advanceProgramme(
    state: ProgrammeState,
    frame: ProgrammeFrame,
): { state: ProgrammeState; cue: 'hold' | 'answer' | 'next' } {
    if (frame.held) return { state, cue: 'hold' };
    if (frame.generation !== state.generation) {
        return { state: startProgramme(frame.generation), cue: 'next' };
    }
    if (frame.reducedMotion || frame.deltaSeconds <= 0) return { state, cue: 'hold' };
    const elapsed = state.elapsed + frame.deltaSeconds;
    const accent = frame.features.events.onset.some(event => event.strength >= 0.42);
    if (elapsed >= frame.minimumSeconds && (accent || elapsed >= frame.minimumSeconds + 9)) {
        return { state: startProgramme(frame.generation), cue: 'next' };
    }
    const halfway = frame.minimumSeconds / 2;
    if (state.passage === 'opening' && elapsed >= halfway && (accent || elapsed >= halfway + 4)) {
        return { state: { ...state, elapsed, passage: 'answer' }, cue: 'answer' };
    }
    return { state: { ...state, elapsed }, cue: 'hold' };
}
