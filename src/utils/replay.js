// Reading the replay of a game (server/game.js, "The replay of a game"):
// where each player was at a moment, which side they were on, and what
// happened when. Every time here is in milliseconds from the start of the
// game. Pure functions, so they can be unit tested.
import { formatClock } from './game.js';

/** The index of the last entry whose time (its first element) is at or before `at`; -1 if none is */
function lastAtOrBefore(entries, at)
{
    let low = 0;
    let high = entries.length - 1;
    let found = -1;
    while (low <= high)
    {
        const middle = (low + high) >> 1;
        if (entries[middle][0] <= at)
        {
            found = middle;
            low = middle + 1;
        }
        else
        {
            high = middle - 1;
        }
    }
    return found;
}

/**
 * Where a player was at `at`, from their track's points ([[at, latitude,
 * longitude]], oldest first): on the straight line between the fixes either
 * side of it. Null before their first fix (nobody knew where they were);
 * after their last, where that left them.
 */
export function positionAt(points, at)
{
    const index = lastAtOrBefore(points, at);
    if (index < 0) return null;
    const [fromAt, latitude, longitude] = points[index];
    const next = points[index + 1];
    if (!next || next[0] === fromAt) return { latitude, longitude };
    const share = (at - fromAt) / (next[0] - fromAt);
    return { latitude: latitude + (next[1] - latitude) * share, longitude: longitude + (next[2] - longitude) * share };
}

/** Whether a player was seeking at `at`, from their track's sides ([[at, is_seeker]]) */
export function seekingAt(sides, at)
{
    const index = lastAtOrBefore(sides, at);
    return (sides[Math.max(0, index)] ?? [0, false])[1];
}

/** Whether a player's jammer was running at `at`, from their track's jams ([[from, until]]) */
export function jammingAt(jams, at)
{
    return jams.some(([from, until]) => from <= at && at < until);
}

/**
 * The way a player went up to `at`, as one line for each stretch on one
 * side: [{ seeker, path: [[latitude, longitude]] }]. A hider who is caught
 * has a hider's line up to there and a seeker's line from it.
 */
export function trailsUntil(track, at)
{
    const trails = [];
    track.sides.forEach(([from, seeker], index) =>
    {
        const until = Math.min(at, track.sides[index + 1]?.[0] ?? Infinity);
        if (until < from) return;
        const start = positionAt(track.points, from);
        const end = positionAt(track.points, until);
        if (!end) return;
        const between = track.points.filter(([time]) => time > from && time < until).map(([, latitude, longitude]) => [latitude, longitude]);
        const path = [...(start ? [[start.latitude, start.longitude]] : []), ...between, [end.latitude, end.longitude]];
        trails.push({ seeker, path });
    });
    return trails;
}

/**
 * What happened in a game, in order: [{ at, kind, player_id?, name? }], with
 * kind 'start' | 'release' (the head start is over) | 'found' | 'jam' |
 * 'end'. `game` is the lobby's own record of it, `replay` what the server
 * sent, and `nameOf(player_id)` a name to show.
 */
export function replayEvents(game, replay, nameOf = () => null)
{
    const start = game.started_at;
    const length = replayLength(game);
    const events = [{ at: 0, kind: 'start' }];
    const release = game.head_start_ends_at - start;
    if (release > 0 && release < length) events.push({ at: release, kind: 'release' });
    for (const one of game.found ?? [])
    {
        events.push({ at: Math.min(length, Math.max(0, one.at - start)), kind: 'found', player_id: one.player_id, name: nameOf(one.player_id) ?? one.name });
    }
    for (const track of replay?.players ?? [])
    {
        for (const [from] of track.jams)
        {
            if (from <= length) events.push({ at: from, kind: 'jam', player_id: track.player_id, name: nameOf(track.player_id) ?? track.name });
        }
    }
    events.push({ at: length, kind: 'end' });
    // (in the order given where two share a moment: the end stays last)
    return events.map((event, index) => ({ event, index })).sort((a, b) => a.event.at - b.event.at || a.index - b.index).map(({ event }) => event);
}

/** How long a finished game ran, head start included, in milliseconds */
export function replayLength(game)
{
    return Math.max(0, (game?.ended_at ?? 0) - (game?.started_at ?? 0));
}

/**
 * The clock at a moment of a replay, as the results count it: from when the
 * seekers set off (`release`, the length of the head start), so the moment
 * of a find reads as the results list has it. Before the release it counts
 * down to it, with a minus.
 */
export function replayClock(at, release)
{
    return at < release ? `−${formatClock(release - at)}` : formatClock(at - release);
}

// How many times faster than life a replay can run
export const REPLAY_SPEEDS = [1, 2, 5, 10, 20, 40, 80, 160];
// A replay opens at the speed that plays the whole game in about this long
const WHOLE_GAME_S = 45;

/** The speed a replay of this length opens at */
export function replaySpeed(lengthMs)
{
    const wanted = lengthMs / 1000 / WHOLE_GAME_S;
    return REPLAY_SPEEDS.find((speed) => speed >= wanted) ?? REPLAY_SPEEDS[REPLAY_SPEEDS.length - 1];
}
