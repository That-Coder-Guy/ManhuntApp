import { useEffect, useState } from 'react';
import { fetchSessions } from '../utils/api.js';
import { listSessions, clearSession } from '../utils/session.js';

// How often to look again while the home page is open: a lobby that closes
// goes from the list, and one that couldn't be asked about comes onto it
const RECHECK_MS = 15_000;

/**
 * The lobbies this phone has been in that are still going, newest first:
 * `{ lobby_id, lobby_name, phase, remembered }`, as the server has
 * them. Those that are gone are dropped from the phone as well. Without a
 * connection the list stays as it last was.
 */
function useRejoinable()
{
    const [lobbies, setLobbies] = useState([]);

    useEffect(() =>
    {
        let active = true;

        async function check()
        {
            if (document.visibilityState !== 'visible') return;
            const known = listSessions();
            const going = known.length ? await fetchSessions(known) : [];
            if (!active || !going) return; // no answer: nothing is known to be over
            const ids = new Set(going.map((lobby) => lobby.lobby_id));
            for (const { lobbyId } of known) if (!ids.has(lobbyId)) clearSession(lobbyId, { everything: true });
            setLobbies(going);
        }

        check();
        const timer = setInterval(check, RECHECK_MS);
        document.addEventListener('visibilitychange', check);
        window.addEventListener('online', check);
        return () =>
        {
            active = false;
            clearInterval(timer);
            document.removeEventListener('visibilitychange', check);
            window.removeEventListener('online', check);
        };
    }, []);

    return lobbies;
}

export default useRejoinable;
