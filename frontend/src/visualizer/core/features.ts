/**
 * Audio feature bus (spec section 7).
 *
 * The worklet detects; this bus presents. It normalizes raw measures into [0, 1], holds detected
 * events until they are actually audible, converts audio-thread timestamps into playback time, and
 * applies the clock's freeze and invalidation effects.
 *
 * Pure: `advanceFeatureBus` is a reducer, so latency handling and freeze behavior are testable
 * without an `AudioContext`.
 */

import {
    createExcitationFollower,
    createPeakFollower,
    followExcitation,
    followPeak,
    type BandName,
    type ExcitationFollower,
    type PeakFollower,
    PINK_BAND_WEIGHTS,
    SPECTRAL_BANDS,
} from './analysis';
import type { GestureValues } from './gestures';
import { clamp01 } from './bindings';
import { type ClockEffect, type PlaybackClock } from './clock';
import { createDistributionFollower, followDistribution, type DistributionFollower } from './distribution';

export interface TimedFeatureEvent {
    feature: string;
    playbackTime: number;
    audioTime: number;
    strength: number;
    metadata?: Record<string, number>;
}

/**
 * Level and excitation are two different questions and plugins want different ones.
 *
 * Level is where a measure sits against the loudest thing heard lately. It carries the balance
 * between bands, and on mastered music it is close to constant: the dominant band sits near the top
 * of its range and a quiet band sits near the bottom of its own, whatever the music is doing.
 *
 * Excitation is how far a measure sits above its own recent behaviour. It is near zero at rest
 * however loud the track is, and rises on the events a listener would call musical. A parameter that
 * should respond to *what is happening* wants excitation; one that should respond to *what is there*
 * wants level.
 */
export interface ContinuousFeatures {
    rms: number;
    peak: number;

    subBass: number;
    bass: number;
    lowMid: number;
    mid: number;
    highMid: number;
    treble: number;

    rmsExcite: number;
    subBassExcite: number;
    bassExcite: number;
    lowMidExcite: number;
    midExcite: number;
    highMidExcite: number;
    trebleExcite: number;

    spectralCentroid: number;
    spectralFlux: number;

    /**
     * How recently something struck: one envelope over detected onsets, fast to rise and quick to
     * fall.
     *
     * Beat phase is a position between beats, not an event — it runs whether or not anything is
     * happening, so driving motion from it gives a metronome rather than a response. This is the
     * signal for "something just happened", and it is what the composite breathes on.
     */
    transient: number;

    beatConfidence: number;
    beatPhase: number;

    leftLevel: number;
    rightLevel: number;

    /**
     * Where the image sits between the speakers: 0 hard left, 0.5 centred, 1 hard right.
     *
     * Carried centred rather than signed because every consumer reaches it through a binding, and a
     * binding normalizes its input from `[0, 1]`. As a signed measure the whole leftward half read
     * exactly zero, and since real mixes sit within a few hundredths of centre the rightward half
     * read almost zero too — so all six bindings on the only feature in the `lateral-force` role sat
     * at their output floor. A binding wanting a signed value asks for one in its `outputRange`.
     */
    stereoBalance: number;
}

export interface AudioFeatureBus {
    gestures?: GestureValues;
    continuous: ContinuousFeatures;
    events: {
        onset: TimedFeatureEvent[];
        beat: TimedFeatureEvent[];
        sectionChange: TimedFeatureEvent[];
    };
    waveform: Float32Array;
    spectrum: Float32Array;
}

/** One detection posted by the worklet, timestamped on the audio render thread. */
export interface RawOnset {
    audioTime: number;
    strength: number;
    /** Measured in the attack's FFT window, before display-frame coalescing. */
    lowExcitation: number;
}

/** What the worklet posts each analysis frame. Raw, unnormalized, audio-thread timestamps. */
export interface FeatureSnapshot {
    audioTime: number;

    rms: number;
    peak: number;
    bands: Record<BandName, number>;
    spectralCentroidHz: number;
    spectralFlux: number;

    leftLevel: number;
    rightLevel: number;

    beatPeriodSeconds: number;
    beatConfidence: number;
    beatAnchorAudioTime: number;

    onsets: RawOnset[];

    waveform: Float32Array;
    spectrum: Float32Array;
}

export interface FeatureBusInput {
    /** Absent on frames where no new analysis arrived; continuous values then hold. */
    snapshot?: FeatureSnapshot;
    clock: PlaybackClock;
    effects: readonly ClockEffect[];
    /** `AudioContext.currentTime` for this frame. */
    currentAudioTime: number;
    /** `outputLatency + baseLatency`, or the fallback estimate. */
    latencySeconds: number;
    /** Frozen-aware: 0 while the clock is frozen. */
    deltaSeconds: number;
}

/**
 * Followers for the measures that self-normalize.
 *
 * `bands` is deliberately one shared ceiling for all six bands rather than one each, and what that
 * buys is a gain applied to the whole mix at once dividing out: a fade changes no band's level,
 * because the balance did not change. Per-band ceilings would report a fade as six independent
 * events.
 *
 * A shared ceiling only works over quantities that are comparable to begin with, which raw band means
 * are not — see PINK_BAND_WEIGHTS, which is applied before the ceiling is taken. Without it the
 * ceiling was always set by the low bands and the high ones sat in the bottom one percent of their
 * range for the length of a track.
 *
 * This stage no longer decides what a consumer sees. The relative balance it produces — a quiet band
 * sitting low in its range for the length of a track — is exactly the compression `OCCUPANCY_CHANNELS`
 * below removes, and that is a deliberate reversal: a treble-bound parameter should be expressive on a
 * bass-heavy mix rather than proportionally inert. Balance survives here, in the raw material every
 * later stage is derived from, and in excitation, which is measured from raw energy and never from
 * the scaled level.
 */
export type FollowerName = 'rms' | 'peak' | 'flux' | 'bands' | 'spectrum';

/**
 * Channels whose occupancy of `[0, 1]` is normalized against their own recent distribution.
 *
 * The stage above answers "how loud is this against the loudest thing lately", which is what carries
 * the balance between bands. It is not what a consumer's `[0, 1]` asks, and the gap between the two
 * is why the median binding in the catalog traversed nineteen percent of the range its author wrote:
 * measured over real material `mid` lives between 0.150 and 0.254, so a parameter mapped across
 * `[0, 1]` moved a tenth of its span for the length of a track.
 *
 * Only levels are listed. An excitation channel is a gate, an envelope is a shape, and both carry
 * their meaning in a distribution that is deliberately not uniform:
 *
 * - `*Excite` — two deviations above a running mean, so a median of zero and a ninety-fifth
 *   percentile of one is the signal, not a defect. `distributeReactivity` already refuses to move a
 *   binding between the two kinds for the same reason.
 * - `transient` — an onset envelope. Its low resting value is what makes the accumulation's
 *   `transientPunch` a pulse rather than a level; spreading it uniformly would leave the frame
 *   punching half the time.
 * - `spectralFlux` — event-shaped, and the first feature in the `burst` role pool.
 * - `beatPhase` — uniform over `[0, 1]` by construction already.
 * - `beatConfidence` — a confidence in a measurement, not a measurement.
 */
export type OccupancyName = BandName | 'rms' | 'peak' | 'spectralCentroid' | 'stereoBalance';

export const OCCUPANCY_CHANNELS: readonly OccupancyName[] = [
    'rms',
    'peak',
    'subBass',
    'bass',
    'lowMid',
    'mid',
    'highMid',
    'treble',
    'spectralCentroid',
    'stereoBalance',
];

/** Measures carrying an excitation channel beside their level: every band, plus overall level. */
export type ExcitationName = BandName | 'rms';

export const EXCITED_MEASURES: readonly ExcitationName[] = [
    'rms',
    'subBass',
    'bass',
    'lowMid',
    'mid',
    'highMid',
    'treble',
];

/** `bass` becomes `bassExcite`, matching how bindings name the feature. */
export function excitationFeatureName(measure: ExcitationName): string {
    return `${measure}Excite`;
}

export interface FeatureBusState {
    bus: AudioFeatureBus;
    followers: Record<FollowerName, PeakFollower>;
    /**
     * Per-measure running statistics. Kept separate from the peak followers because they answer a
     * different question and must not share a ceiling — coupling them is what flattened the bands.
     */
    excitation: Record<ExcitationName, ExcitationFollower>;
    /**
     * Per-channel distribution of the normalized level, so each one occupies the range its consumers
     * assume. Deliberately slower than the shared ceiling above it: the ceiling carries balance
     * between bands within a moment, this carries occupancy across tens of seconds.
     */
    occupancy: Record<OccupancyName, DistributionFollower>;
    pendingOnsets: readonly RawOnset[];
    /** Events detected before this audio time are discarded rather than presented. */
    transientGateUntilAudioTime: number;
    beat: { periodSeconds: number; confidence: number; anchorAudioTime: number };
    /** audioTime + offset = playbackTime. Re-observed while playing. */
    audioToPlaybackOffset: number;
    /**
     * Audio time of the last beat whose event was emitted, so each beat fires once.
     *
     * A time rather than an index because the grid anchor moves, which renumbers every index.
     */
    lastEmittedBeatAudioTime: number;
}

/**
 * How long after resuming to keep discarding detections. Long enough to cover a queued transient
 * from before the freeze, short enough that the first real hit after resume still lands.
 */
export const TRANSIENT_GATE_SECONDS = 0.12;

/**
 * Bounds of the pre-map that puts the spectral centroid on a `[0, 1]` footing before its own
 * distribution is taken.
 *
 * A linear cut at eight kilohertz stood here, and it saturated: measured on real material the median
 * read 0.999 and on a synthesised bed 0.762 with a ninety-fifth percentile pinned at one. The centroid
 * is a magnitude-weighted mean over bins reaching to half the sample rate, so a broadband floor alone
 * carries it most of the way up, and a channel driving palette movement and complexity was a constant.
 *
 * Logarithmic, because that is how pitch and brightness are heard — an octave is an octave wherever it
 * sits — and wide enough at both ends that no real material reaches either. Where the centroid
 * actually lives within this span is then the distribution stage's question, not a constant's.
 */
const CENTROID_FLOOR_HZ = 20;
const CENTROID_CEILING_HZ = 20000;

/** Log-frequency position of a centroid within the audible span, clamped to it. */
export function centroidPosition(hz: number): number {
    if (!(hz > CENTROID_FLOOR_HZ)) {
        return 0;
    }

    return clamp01(
        Math.log2(hz / CENTROID_FLOOR_HZ) / Math.log2(CENTROID_CEILING_HZ / CENTROID_FLOOR_HZ),
    );
}

/**
 * How long a transient takes to fall away.
 *
 * Short enough that consecutive hits read as separate, long enough that one hit is visible for more
 * than a frame at any plausible frame rate.
 */
const TRANSIENT_RELEASE_SECONDS = 0.22;

const EMPTY_SPECTRUM = new Float32Array(0);

export function createFeatureBusState(): FeatureBusState {
    const followers: Record<FollowerName, PeakFollower> = {
        rms: createPeakFollower(),
        peak: createPeakFollower(),
        flux: createPeakFollower(),
        bands: createPeakFollower(),
        spectrum: createPeakFollower(),
    };

    return {
        bus: {
            continuous: zeroContinuous(),
            events: { onset: [], beat: [], sectionChange: [] },
            waveform: EMPTY_SPECTRUM,
            spectrum: EMPTY_SPECTRUM,
        },
        followers,
        excitation: Object.fromEntries(
            EXCITED_MEASURES.map((measure) => [measure, createExcitationFollower()]),
        ) as Record<ExcitationName, ExcitationFollower>,
        occupancy: Object.fromEntries(
            OCCUPANCY_CHANNELS.map((channel) => [channel, createDistributionFollower()]),
        ) as Record<OccupancyName, DistributionFollower>,
        pendingOnsets: [],
        transientGateUntilAudioTime: 0,
        beat: { periodSeconds: 0, confidence: 0, anchorAudioTime: 0 },
        audioToPlaybackOffset: 0,
        lastEmittedBeatAudioTime: Number.NEGATIVE_INFINITY,
    };
}

export function advanceFeatureBus(state: FeatureBusState, input: FeatureBusInput): FeatureBusState {
    const afterEffects = applyEffects(state, input);
    const withSnapshot = input.snapshot
        ? absorbSnapshot(afterEffects, input, input.snapshot)
        : afterEffects;

    return presentEvents(withSnapshot, input);
}

function applyEffects(state: FeatureBusState, input: FeatureBusInput): FeatureBusState {
    if (input.effects.length === 0) {
        return state;
    }

    let next = state;

    if (input.effects.includes('clear-pending-events')) {
        next = {
            ...next,
            pendingOnsets: [],
            bus: { ...next.bus, events: { onset: [], beat: [], sectionChange: [] } },
        };
    }

    if (input.effects.includes('invalidate-tempo')) {
        next = {
            ...next,
            beat: { periodSeconds: 0, confidence: 0, anchorAudioTime: 0 },
            lastEmittedBeatAudioTime: Number.NEGATIVE_INFINITY,
            bus: {
                ...next.bus,
                continuous: { ...next.bus.continuous, beatConfidence: 0, beatPhase: 0 },
            },
        };
    }

    if (input.effects.includes('clear-analysis-history')) {
        // Excitation is short-term history by definition. Carrying a mean across a seek would report
        // the new position as a large event purely because it differs from the old one.
        //
        // Occupancy is deliberately kept. It is a forty-second distribution, so discarding it on
        // every seek and track change would mean the mapping was warming up more often than it was
        // running, and a cold start puts every channel back on its raw value — which is the state
        // this whole stage exists to leave. Statistics from the previous track are a reasonable
        // prior, and the window replaces them within a minute either way.
        next = {
            ...next,
            audioToPlaybackOffset: 0,
            excitation: Object.fromEntries(
                EXCITED_MEASURES.map((measure) => [measure, createExcitationFollower()]),
            ) as Record<ExcitationName, ExcitationFollower>,
        };
    }

    if (input.effects.includes('suppress-transients')) {
        next = {
            ...next,
            transientGateUntilAudioTime: input.currentAudioTime + TRANSIENT_GATE_SECONDS,
        };
    }

    return next;
}

/**
 * Puts the posted spectrum on the same nought-to-one footing as every other channel on the bus.
 *
 * What arrives is raw FFT magnitude at a scale of two over the transform size, averaged a further
 * eight to one by the worklet. Measured over real material the posted bins have a median of 7.7e-5
 * and a ninety-fifth percentile of 5.4e-3, so a consumer treating them as normalized reads a flat
 * line: `SpectrumGeometrySource` produced contour vertices whose median height was 0.4 percent above
 * the bottom of the frame, and a radial mode whose median radius was 0.3024 against a nominal range
 * of 0.30 to 0.95 — a near-perfect circle, which is the thin line on black that gets reported.
 *
 * Its gain parameter could have been raised into the hundreds to compensate, but that constant would
 * be wrong again the next time the transform size or the worklet's averaging changed. The peak
 * follower is the same one the level channels use, so the spectrum breathes with the music rather
 * than being pinned by a fixed ceiling.
 */
function normalizeSpectrum(
    spectrum: Float32Array,
    normalizeWith: (key: FollowerName, value: number) => number,
): Float32Array {
    if (spectrum.length === 0) {
        return spectrum;
    }

    let loudest = 0;
    for (let bin = 0; bin < spectrum.length; bin += 1) {
        if (spectrum[bin] > loudest) {
            loudest = spectrum[bin];
        }
    }

    // Advances the follower, and returns where this frame's loudest bin sits under the resulting
    // ceiling. The ceiling itself is what the whole array is divided by.
    const scaled = normalizeWith('spectrum', loudest);
    const ceiling = loudest > 0 ? loudest / Math.max(scaled, 1e-6) : 0;
    if (ceiling <= 0) {
        return new Float32Array(spectrum.length);
    }

    const normalized = new Float32Array(spectrum.length);
    for (let bin = 0; bin < spectrum.length; bin += 1) {
        normalized[bin] = clamp01(spectrum[bin] / ceiling);
    }

    return normalized;
}

function absorbSnapshot(
    state: FeatureBusState,
    input: FeatureBusInput,
    snapshot: FeatureSnapshot,
): FeatureBusState {
    const followers = { ...state.followers };
    const delta = input.deltaSeconds;

    const normalizeWith = (key: FollowerName, value: number): number => {
        const result = followPeak(followers[key], value, delta);
        followers[key] = result.follower;
        return result.normalized;
    };

    // One shared ceiling, driven by the loudest band, then every band divided by it. Dynamics still
    // come from the ceiling's decay; relative balance between bands survives.
    //
    // Weighted to the pink reference first. Raw band means are not comparable to one another — a wide
    // high band averages many small bins where a narrow low band averages a few large ones — so a
    // shared ceiling over raw values is set by the low bands and leaves the high ones at a few
    // thousandths of full scale forever. See PINK_BAND_WEIGHTS.
    const weighted = {} as Record<BandName, number>;
    let loudestBand = 0;
    for (const band of SPECTRAL_BANDS) {
        const energy = snapshot.bands[band.name] * PINK_BAND_WEIGHTS[band.name];
        weighted[band.name] = energy;
        if (energy > loudestBand) {
            loudestBand = energy;
        }
    }
    normalizeWith('bands', loudestBand);
    const bandCeiling = followers.bands.peak;
    const scaleBand = (band: BandName): number =>
        clamp01(bandCeiling > 0 ? weighted[band] / bandCeiling : 0);

    // Measured from raw energy, never from the scaled level. Running it on scaled values would put
    // every band back under one ceiling and reintroduce exactly the coupling excitation exists to
    // avoid: a quiet band's own dynamics would be divided away by a loud band's peak.
    const excitation = { ...state.excitation };
    const excite = (measure: ExcitationName, raw: number): number => {
        const result = followExcitation(excitation[measure], raw, delta);
        excitation[measure] = result.follower;
        return result.excitation;
    };

    // Second stage: where this level sits inside its own recent distribution. See OCCUPANCY_CHANNELS
    // for why only levels go through it. Applied after the shared ceiling rather than instead of it,
    // so a band that is genuinely absent still reads absent — the distribution's own spread guard is
    // what decides that, and it can only see absence in a value the ceiling has already scaled.
    const occupancy = { ...state.occupancy };
    const occupy = (channel: OccupancyName, level: number): number => {
        const result = followDistribution(occupancy[channel], level, delta);
        occupancy[channel] = result.follower;
        return result.normalized;
    };

    const continuous: ContinuousFeatures = {
        ...state.bus.continuous,
        rms: occupy('rms', normalizeWith('rms', snapshot.rms)),
        peak: occupy('peak', normalizeWith('peak', snapshot.peak)),
        subBass: occupy('subBass', scaleBand('subBass')),
        bass: occupy('bass', scaleBand('bass')),
        lowMid: occupy('lowMid', scaleBand('lowMid')),
        mid: occupy('mid', scaleBand('mid')),
        highMid: occupy('highMid', scaleBand('highMid')),
        treble: occupy('treble', scaleBand('treble')),
        rmsExcite: excite('rms', snapshot.rms),
        subBassExcite: excite('subBass', snapshot.bands.subBass),
        bassExcite: excite('bass', snapshot.bands.bass),
        lowMidExcite: excite('lowMid', snapshot.bands.lowMid),
        midExcite: excite('mid', snapshot.bands.mid),
        highMidExcite: excite('highMid', snapshot.bands.highMid),
        trebleExcite: excite('treble', snapshot.bands.treble),
        spectralFlux: normalizeWith('flux', snapshot.spectralFlux),
        spectralCentroid: occupy('spectralCentroid', centroidPosition(snapshot.spectralCentroidHz)),
        leftLevel: clamp01(snapshot.leftLevel),
        rightLevel: clamp01(snapshot.rightLevel),
        // Folded to [0, 1] before the distribution, so the negative half stops being clamped away.
        // `normalize` maps a binding's input from [0, 1] by default, and the measure is signed, so
        // every leftward moment read exactly zero and the six bindings on this channel sat at their
        // output floor. A binding wanting a signed value says so in its `outputRange`, as
        // `AudioImpulseField.stereo` already does with [-1, 1].
        stereoBalance: occupy(
            'stereoBalance',
            centredStereo(stereoBalance(snapshot.leftLevel, snapshot.rightLevel)),
        ),
        beatConfidence: clamp01(snapshot.beatConfidence),
    };

    // While playing, the gap between audio-thread time and playback time is stable; record it so
    // detected events can be reported in playback time. A frozen clock keeps the last offset.
    const audioToPlaybackOffset = input.clock.state === 'playing'
        ? input.clock.playbackTime - input.currentAudioTime
        : state.audioToPlaybackOffset;

    return {
        ...state,
        followers,
        excitation,
        occupancy,
        audioToPlaybackOffset,
        beat: {
            periodSeconds: snapshot.beatPeriodSeconds,
            confidence: snapshot.beatConfidence,
            anchorAudioTime: snapshot.beatAnchorAudioTime,
        },
        pendingOnsets: [...state.pendingOnsets, ...snapshot.onsets],
        bus: {
            ...state.bus,
            continuous,
            waveform: snapshot.waveform,
            spectrum: normalizeSpectrum(snapshot.spectrum, normalizeWith),
        },
    };
}

/**
 * Releases detections once they are audible, and advances beat phase.
 *
 * An event detected at audio time T is heard at T plus output latency, so it is held until then.
 * That is what keeps a visual reaction within roughly one frame of the sound rather than ahead of it.
 */
function presentEvents(state: FeatureBusState, input: FeatureBusInput): FeatureBusState {
    const audible = input.currentAudioTime - input.latencySeconds;

    const due: RawOnset[] = [];
    const held: RawOnset[] = [];
    for (const onset of state.pendingOnsets) {
        if (onset.audioTime > audible) {
            held.push(onset);
        } else if (onset.audioTime >= state.transientGateUntilAudioTime) {
            due.push(onset);
        }
        // Detections older than the gate are dropped, not presented.
    }

    const onsetEvents = due.map((onset): TimedFeatureEvent => ({
        feature: 'onset',
        audioTime: onset.audioTime,
        playbackTime: onset.audioTime + state.audioToPlaybackOffset,
        strength: onset.strength,
        metadata: { lowExcitation: onset.lowExcitation },
    }));

    const { beatEvents, lastEmittedBeatAudioTime, beatPhase } = advanceBeat(state, input, audible);

    // One envelope over everything that just struck. Rises to the strongest onset released this
    // frame and falls over a fixed time, so it reads as a hit rather than as a level.
    const strongest = onsetEvents.reduce((highest, event) => Math.max(highest, event.strength), 0);
    const decayed = input.deltaSeconds > 0
        ? state.bus.continuous.transient * Math.exp(-input.deltaSeconds / TRANSIENT_RELEASE_SECONDS)
        : state.bus.continuous.transient;
    const transient = clamp01(Math.max(strongest, decayed));

    return {
        ...state,
        pendingOnsets: held,
        lastEmittedBeatAudioTime,
        bus: {
            ...state.bus,
            continuous: { ...state.bus.continuous, beatPhase, transient },
            events: {
                onset: onsetEvents,
                beat: beatEvents,
                // Section detection is not implemented; the channel exists for consumers.
                sectionChange: [],
            },
        },
    };
}

function advanceBeat(
    state: FeatureBusState,
    input: FeatureBusInput,
    audible: number,
): { beatEvents: TimedFeatureEvent[]; lastEmittedBeatAudioTime: number; beatPhase: number } {
    const { periodSeconds, confidence, anchorAudioTime } = state.beat;

    // No confident tempo, or a frozen clock, holds phase still rather than free-running.
    if (periodSeconds <= 0 || confidence <= 0 || input.deltaSeconds <= 0) {
        return {
            beatEvents: [],
            lastEmittedBeatAudioTime: state.lastEmittedBeatAudioTime,
            beatPhase: periodSeconds > 0 && confidence > 0 ? state.bus.continuous.beatPhase : 0,
        };
    }

    const elapsedBeats = (audible - anchorAudioTime) / periodSeconds;
    const beatIndex = Math.floor(elapsedBeats);
    const phase = elapsedBeats - beatIndex;
    const beatAudioTime = anchorAudioTime + beatIndex * periodSeconds;

    // Deduplicated by the beat's own position in time, not by its index.
    //
    // An index is only meaningful relative to an anchor, and the anchor moves — see `anchorFor`. A
    // monotone high-water mark over a renumbered index is unrecoverable in one direction: once the
    // mark was set high, every later re-anchor restarted the count below it and no beat ever fired
    // again. Half a period of separation is enough to reject the same grid position seen on
    // consecutive frames while accepting the next one.
    const alreadyEmitted = beatAudioTime <= state.lastEmittedBeatAudioTime + periodSeconds * 0.5;

    if (alreadyEmitted || audible < state.transientGateUntilAudioTime) {
        return {
            beatEvents: [],
            lastEmittedBeatAudioTime: state.lastEmittedBeatAudioTime,
            beatPhase: phase,
        };
    }

    return {
        beatEvents: [{
            feature: 'beat',
            audioTime: beatAudioTime,
            playbackTime: beatAudioTime + state.audioToPlaybackOffset,
            strength: confidence,
        }],
        lastEmittedBeatAudioTime: beatAudioTime,
        beatPhase: phase,
    };
}

/** A signed balance as a position on the bus: 0 is hard left, 0.5 centred, 1 hard right. */
export function centredStereo(balance: number): number {
    return clamp01(balance * 0.5 + 0.5);
}

/**
 * Signed balance, negative left and positive right. The raw measure; see `centredStereo` for the form
 * the bus carries.
 */
export function stereoBalance(leftLevel: number, rightLevel: number): number {
    const total = leftLevel + rightLevel;
    if (total <= 0) {
        return 0;
    }

    const balance = (rightLevel - leftLevel) / total;
    return balance < -1 ? -1 : balance > 1 ? 1 : balance;
}

/**
 * A bus carrying silence.
 *
 * The starting state of a real bus, and the base every caller that needs a bus with two or three
 * features set should build on. Exported so adding a feature does not mean editing every place one
 * was hand-built.
 */
export function silentFeatureBus(
    overrides: Partial<ContinuousFeatures> = {},
): AudioFeatureBus {
    return {
        continuous: { ...zeroContinuous(), ...overrides },
        events: { onset: [], beat: [], sectionChange: [] },
        waveform: EMPTY_SPECTRUM,
        spectrum: EMPTY_SPECTRUM,
    };
}

function zeroContinuous(): ContinuousFeatures {
    return {
        rms: 0,
        peak: 0,
        subBass: 0,
        bass: 0,
        lowMid: 0,
        mid: 0,
        highMid: 0,
        treble: 0,
        rmsExcite: 0,
        subBassExcite: 0,
        bassExcite: 0,
        lowMidExcite: 0,
        midExcite: 0,
        highMidExcite: 0,
        trebleExcite: 0,
        spectralCentroid: 0,
        spectralFlux: 0,
        transient: 0,
        beatConfidence: 0,
        beatPhase: 0,
        leftLevel: 0,
        rightLevel: 0,
        // Silence is centred, not hard left. As zero it pushed every lateral-force parameter to the
        // bottom of its range before a single frame of audio had arrived.
        stereoBalance: 0.5,
    };
}
