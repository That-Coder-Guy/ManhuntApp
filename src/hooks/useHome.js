import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { createLobby, fetchServerVersion } from '../utils/api.js';
import { APP_VERSION, isDifferentVersion } from '../utils/version.js';
import { useUpdateReady, applyAppUpdate } from '../utils/appUpdate.js';
import { parseLobbyId, lobbyPath } from '../utils/lobbyLink.js';
import { updateSession, clearSession } from '../utils/session.js';
import useRejoinable from './useRejoinable.js';

export const PHASE_NAMES = { lobby: 'Waiting to start', playing: 'Game in progress', ended: 'Round over' };

/** What the home page knows and can do, for both of its designs */
function useHome()
{
    const [newLobbyName, setNewLobbyName] = useState('');
    const [joinLobbyId, setJoinLobbyId] = useState('');
    const [isCreating, setIsCreating] = useState(false);
    const [isScannerOpen, setIsScannerOpen] = useState(false);
    const [toast, setToast] = useState('');
    const [serverVersion, setServerVersion] = useState(null);
    const rejoinable = useRejoinable();
    const navigate = useNavigate();

    // The server's version: if it differs, this phone is showing an older
    // (or newer) copy of the app than the server runs
    useEffect(() =>
    {
        let active = true;
        fetchServerVersion().then((version) => { if (active) setServerVersion(version); });
        return () => { active = false; };
    }, []);
    const outOfStep = isDifferentVersion(APP_VERSION, serverVersion);

    // A downloaded update applies itself here, unless that would throw away
    // something being typed; then the version line offers it instead
    const updateReady = useUpdateReady();
    const joining = !!joinLobbyId.trim();
    const busy = !!newLobbyName.trim() || joining || isCreating || isScannerOpen;
    useEffect(() =>
    {
        if (updateReady && !busy) applyAppUpdate();
    }, [updateReady, busy]);

    async function createLobbyClick()
    {
        const name = newLobbyName.trim();
        if (!name) return setToast('Enter a lobby name');

        setIsCreating(true);
        try {
            const { lobby_id: lobbyId, host_key: hostKey } = await createLobby(name);
            // The key is what makes this player the host once they join
            updateSession(lobbyId, { hostKey });
            navigate(lobbyPath(lobbyId));
        } catch (error) {
            console.error('Error creating lobby:', error);
            setToast("Couldn’t create lobby. Check your connection.");
        } finally {
            setIsCreating(false);
        }
    }

    function joinLobbyClick()
    {
        if (!joinLobbyId.trim()) return setToast('Enter a lobby ID or invite link');

        const lobbyId = parseLobbyId(joinLobbyId);
        if (!lobbyId) return setToast("Invalid lobby ID or invite link");
        navigate(lobbyPath(lobbyId));
    }

    function rejoin({ lobby_id: lobbyId, remembered })
    {
        // A token the lobby no longer knows would only be refused: join afresh
        if (!remembered) clearSession(lobbyId);
        navigate(lobbyPath(lobbyId));
    }

    // Invite codes encode the join URL, so a scan joins straight away, the
    // same as when the phone's own camera opens the link
    function handleScan(scannedText)
    {
        setIsScannerOpen(false);
        const lobbyId = parseLobbyId(scannedText);
        if (!lobbyId) return setToast("Scan a Manhunt invite code");
        navigate(lobbyPath(lobbyId));
    }

    return {
        newLobbyName, setNewLobbyName, joinLobbyId, setJoinLobbyId, joining, isCreating, isScannerOpen, setIsScannerOpen,
        toast, setToast, serverVersion, outOfStep, updateReady, rejoinable, createLobbyClick, joinLobbyClick, rejoin, handleScan
    };
}

export default useHome;
