// The seeker's list is put back in order only once someone is this much nearer
// than a hider above them, so two at about the same distance don't keep swapping
const LEAD_M = 5;

/**
 * Nearest first, without fuss: `previous` (ids, as last shown) is kept while
 * nobody in it is clearly nearer than someone above them. `distances` maps
 * each id to metres, or null where it isn't known (last).
 */
export function nearestFirst(previous, distances)
{
    const far = (id) => distances.get(id) ?? Infinity;
    const known = previous.filter((id) => distances.has(id));
    const order = [...known, ...[...distances.keys()].filter((id) => !previous.includes(id))];
    // (someone new goes straight to their place, and so does everybody the first time)
    let farthest = 0;
    const settled = known.length === order.length && order.every((id) =>
    {
        const inPlace = far(id) >= farthest - LEAD_M;
        farthest = Math.max(farthest, far(id));
        return inPlace;
    });
    return settled ? order : order.sort((a, b) => (far(a) === far(b) ? 0 : far(a) - far(b)));
}
