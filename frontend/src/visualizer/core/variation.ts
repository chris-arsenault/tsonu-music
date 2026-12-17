import { createRng } from './random';

export type Axes = Readonly<Record<string, readonly [string, ...string[]]>>;
export type Variation = Readonly<Record<string, string>>;

/** Each axis has its own draw. Reordering axes or pinning a choice leaves the rest intact. */
export function arrange<A extends Axes>(
    axes: A, entropy: string, pins: Variation = {},
): { [K in keyof A]: A[K][number] } {
    const rng = createRng(entropy);
    return Object.fromEntries(Object.entries(axes).map(([key, values]) => [
        key, values.includes(pins[key]) ? pins[key] : rng.fork(key).pick(values),
    ])) as { [K in keyof A]: A[K][number] };
}
