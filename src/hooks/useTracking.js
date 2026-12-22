import { useEffect, useState } from 'react';
import useNow from './useNow';
import { calculateDistance } from '../utils/geo';

// Each seeker's choice of compass or map is remembered on their phone
const TRACK_MODE_KEY = 'manhunt.trackMode';

function loadTrackMode()
{
    try { return localStorage.getItem(TRACK_MODE_KEY) === 'map' ? 'map' : 'compass'; } catch { return 'compass'; }
}

/** The seeker's screen in either design: who can be tracked, who is, and with what */
function useTracking(players, currentLocation)
{
    const now = useNow();
    const [selectedId, setSelectedId] = useState(null);
    const [mode, setMode] = useState(loadTrackMode);

    function chooseMode(next)
    {
        setMode(next);
        try { localStorage.setItem(TRACK_MODE_KEY, next); } catch { /* not remembered */ }
    }

    // A hider who is jamming has vanished: off the list, off the map, and
    // if they were being tracked, back to the list. (The server sends no
    // position for them either, so there is nothing to show)
    const everyHider = players.filter((player) => !player.is_seeker);
    const hiders = everyHider.filter((player) => !player.jammed_until);
    const seekers = players.filter((player) => player.is_seeker);
    const distanceTo = (player) =>
        calculateDistance(currentLocation.latitude, currentLocation.longitude, player.latitude, player.longitude);

    // A selected hider who left, switched roles or jams simply drops back to the list
    const selected = hiders.find((h) => h.player_id === selectedId);
    // And stays there: when a hider who jammed comes back, the seeker picks
    // them again from the list, not thrown back onto their compass
    useEffect(() =>
    {
        if (selectedId !== null && !selected) setSelectedId(null);
    }, [selectedId, selected]);

    return { now, everyHider, hiders, seekers, distanceTo, selected, setSelectedId, mode, chooseMode };
}

export default useTracking;
