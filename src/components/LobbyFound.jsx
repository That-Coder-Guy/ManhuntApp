import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    IonPage, IonHeader, IonToolbar, IonTitle, IonContent, IonFooter,
    IonButtons, IonButton, IonIcon, IonAlert, IonToast, IonPopover, IonList, IonItem, IonLabel
} from '@ionic/react';
import { qrCodeOutline, peopleOutline, exitOutline, stopCircleOutline, chatbubbleOutline, ellipsisHorizontal } from 'ionicons/icons';
import ProfileCard from './ProfileCard';
import LobbyPlayers from './LobbyPlayers';
import SettingsSheet from './SettingsSheet';
import SeekerView from './SeekerView';
import HiderView from './HiderView';
import PlayerTableModal from './PlayerTableModal';
import ShareModal from './ShareModal';
import ChatModal from './ChatModal';
import ConnectionBanner from './ConnectionBanner';
import { PlayerListCard } from './PlayerList';
import { SettingsRow, GameStatusCard, AbilitiesMenu, GameOverCard, ReplayRow, PhaseFooter, FoundFooter, TagFooter } from './GamePanels';
import Replay from './Replay';
import { TagCodeModal, TagScanner } from './Tagging';
import NewLobby from '../new/NewLobby';
import { PHASE } from '../hooks/useLobbySocket';
import useGeolocation from '../hooks/useGeolocation';
import useWakeLock from '../hooks/useWakeLock';
import { useLocationPermission, useKeepScreenOn } from '../hooks/usePermissions';
import { withDummyPlayers } from '../utils/dummyPlayers';
import { playerName } from '../utils/players';
import { playersNeeded, seekerCount } from '../utils/game';
import { useUpdateReady, applyAppUpdate } from '../utils/appUpdate';
import { useNewDesign } from '../utils/design';
import { unreadCount, loadLastRead, saveLastRead, inChannel, sideChannel, EVERYONE } from '../utils/chat';

const LOBBY_LIST_IDS = { card: 'lobby-players-card', title: 'lobby-players-title', list: 'lobby-players-list', empty: 'no-players' };

// Each hider's choice of the seekers card or the map is remembered on their phone
const HIDER_MODE_KEY = 'manhunt.hiderMode';

function loadHiderMode()
{
    try { return localStorage.getItem(HIDER_MODE_KEY) === 'map' ? 'map' : 'info'; } catch { return 'info'; }
}

/**
 * One lobby, through its three phases:
 *   lobby   — pregame: profile, role, rules, players; the host starts it
 *   playing — the hunt: status card plus the seeker or hider view
 *   ended   — result, and the replay a tap after it; the host takes everyone
 *             back to the lobby
 */
function LobbyFound({ lobbyId, lobby })
{
    const navigate = useNavigate();
    const {
        lobbyName, selfPlayer, players, phase, hostId, isHost, settings, game, seekerInfo, jam, tagCode, avatars,
        clockOffset, connectionState, lastSyncTime, updateLocation, updatePlayer, setAvatar,
        declareFound, foundNotice, startJam, jamNotice, getReplay, chat, sendChat, reactChat, hostActions, leaveLobby
    } = lobby;

    // Location is followed once it's allowed (in "Before you play", or the
    // installed app's setup); otherwise it's asked for when the game starts,
    // or when the host wants the map centred on them
    const [locationStatus] = useLocationPermission();
    const [locationAsked, setLocationAsked] = useState(false);
    const wantLocation = phase === PHASE.PLAYING || locationStatus === 'granted' || locationAsked;
    // Hiders' fixes are steadied, for indoors (utils/positionFilter.js)
    const { location: currentLocation, gpsError, gpsDenied } = useGeolocation(wantLocation, updateLocation, { smooth: !selfPlayer?.is_seeker });

    // The screen stays on during a game, unless turned off in Settings
    const [keepScreenOn] = useKeepScreenOn();
    useWakeLock(phase === PHASE.PLAYING && keepScreenOn);

    const [isPlayersOpen, setIsPlayersOpen] = useState(false);
    const [isShareOpen, setIsShareOpen] = useState(false);
    // Tagging (Tagging.jsx): the seeker's code, and the hider's scanner
    const [isTagCodeOpen, setIsTagCodeOpen] = useState(false);
    const [isTagScanOpen, setIsTagScanOpen] = useState(false);
    const [hiderMode, setHiderMode] = useState(loadHiderMode);
    function chooseHiderMode(next)
    {
        setHiderMode(next);
        try { localStorage.setItem(HIDER_MODE_KEY, next); } catch { /* not remembered */ }
    }

    const [isTagging, setIsTagging] = useState(false);
    const [isChatOpen, setIsChatOpen] = useState(false);
    // The toolbar's menu (invite, end the game, leave): the tap that opened it, which is
    // also where it's shown, or null while it's closed
    const [menuTap, setMenuTap] = useState(null);
    // Two chats: everyone's, and this player's side's. Which one the sheet
    // is showing ('all' or 'side'), and the last message seen in each: the
    // button counts what came after, in both
    const [chatTab, setChatTab] = useState('all');
    // (no sides before a game: the seekers are picked when it starts)
    const side = phase === PHASE.LOBBY ? null : sideChannel(!!selfPlayer?.is_seeker);
    const chats = { all: inChannel(chat, EVERYONE), side: side ? inChannel(chat, side) : [] };
    // On changing sides (caught, or moved by the host) the sheet goes back to
    // everyone's chat: nobody finds themselves writing to a side they
    // didn't choose to write to
    useEffect(() => { setChatTab('all'); }, [side]);
    const [lastRead, setLastRead] = useState(() => ({ all: loadLastRead(lobbyId), side: loadLastRead(lobbyId, true) }));
    const shownChat = chats[chatTab];
    const newestShown = shownChat.length ? shownChat[shownChat.length - 1].id : 0;
    useEffect(() =>
    {
        // Only the chat on screen is read: the other keeps its count
        if (!isChatOpen || newestShown <= lastRead[chatTab]) return;
        setLastRead((current) => ({ ...current, [chatTab]: newestShown }));
        saveLastRead(lobbyId, newestShown, chatTab === 'side');
    }, [isChatOpen, chatTab, newestShown, lastRead, lobbyId]);
    const unreadIn = (tab) => (isChatOpen && chatTab === tab ? 0 : unreadCount(chats[tab], lastRead[tab], selfPlayer?.player_id));
    const unread = unreadIn('all') + unreadIn('side');
    const [isSettingsOpen, setIsSettingsOpen] = useState(false);
    // The replay is open for one game: the next one's results come first again
    const [replayOf, setReplayOf] = useState(null);
    const showReplay = phase === PHASE.ENDED && !!game && replayOf === game.started_at;
    const [isLeaveConfirmOpen, setIsLeaveConfirmOpen] = useState(false);
    const [isEndConfirmOpen, setIsEndConfirmOpen] = useState(false);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [newDesign] = useNewDesign();

    // A new app version waits out a game; between rounds it can be applied
    const updateReady = useUpdateReady();

    const isSeeker = !!selfPlayer?.is_seeker;
    const everyone = selfPlayer ? [selfPlayer, ...players] : players;
    const host = everyone.find((p) => p.player_id === hostId);
    // Enough players for the seekers the host asked for, and someone for them to find
    const canStart = everyone.length >= playersNeeded(settings);
    const showEnd = isHost && phase === PHASE.PLAYING;
    // What this player's side can do in a game, kept in the Abilities menu
    // (a button under the clock): for now, a hider's jammer where the host allows it
    const hasAbilities = phase === PHASE.PLAYING && !isSeeker && !!jam?.enabled;

    const listProps = {
        players: everyone,
        selfId: selfPlayer?.player_id,
        hostId,
        isHost,
        avatars,
        hostActions,
        // Before a game nobody has a side yet; during one the host can move a player across
        showRoles: phase !== PHASE.LOBBY,
        canMove: phase === PHASE.PLAYING
    };

    const footerProps = {
        phase,
        isHost,
        hostName: host ? playerName(host) : null,
        canStart,
        seekerCount: seekerCount(settings),
        playersNeeded: playersNeeded(settings),
        hostActions
    };

    // Tell each player which side they were picked for, as the game starts
    // (not on coming back to a game already running)
    const lastPhase = useRef(phase);
    useEffect(() =>
    {
        const from = lastPhase.current;
        lastPhase.current = phase;
        // The new design's results say how it ended, where a notice would cover them
        if (newDesign && phase === PHASE.ENDED) setNotice('');
        if (from !== PHASE.LOBBY || phase !== PHASE.PLAYING) return;
        setNotice(isSeeker ? 'You’re a seeker.' : 'You’re a hider.');
        // Only the start of a game should trigger this
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [phase]);

    // Tell everyone when a hider is found
    useEffect(() =>
    {
        if (!foundNotice) return;
        const isMe = foundNotice.player_id === selfPlayer?.player_id;
        const who = everyone.find((p) => p.player_id === foundNotice.player_id);
        const name = who ? playerName(who) : foundNotice.name || 'A hider';
        const left = foundNotice.hiders_left;
        // This phone's code did it: put it away (it's another seeker's business otherwise)
        if (foundNotice.seeker_id === selfPlayer?.player_id) setIsTagCodeOpen(false);
        if (newDesign && left === 0) return; // (the results are opening: they say it)
        setNotice(isMe
            ? 'You’re now a seeker.'
            : `${name} was found · ${left === 0 ? 'no hiders left' : `${left} ${left === 1 ? 'hider' : 'hiders'} left`}`);
        // Only a new notice should trigger this, not every lobby update
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [foundNotice]);

    // Tell the seekers when a hider starts jamming them (the hider's own
    // jammer card says so already)
    useEffect(() =>
    {
        if (!jamNotice || !isSeeker || jamNotice.player_id === selfPlayer?.player_id) return;
        const who = everyone.find((p) => p.player_id === jamNotice.player_id);
        setNotice(`${who ? playerName(who) : jamNotice.name || 'A hider'} is jamming · tracking paused`);
        // Only a new notice should trigger this, not every lobby update
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [jamNotice]);

    // The new design colours itself by the side you're on, its sheets
    // included. They open outside this page, so it's said on the root element
    const sideName = phase === PHASE.PLAYING ? (isSeeker ? 'seeker' : 'hider') : null;
    useEffect(() =>
    {
        const root = document.documentElement;
        if (sideName) root.dataset.side = sideName;
        return () => { delete root.dataset.side; };
    }, [sideName]);

    // leaveLobby never rejects: offline, the server sees the player drop. The
    // phone keeps its token, so the home page can put them back where they were
    async function handleLeave()
    {
        await leaveLobby();
        navigate('/');
    }

    function handleEndGame()
    {
        hostActions.endGame().catch((err) => setError(err.message || "Couldn't end the game."));
    }

    return (
        <IonPage data-testid="lobby-page" data-phase={phase}>
            {newDesign ? (
                <NewLobby
                    lobby={lobby}
                    room={{
                        everyone, isSeeker, location: currentLocation, gpsError, gpsDenied, unread, showReplay, updateReady,
                        hiderMode, isTagging, isMenuOpen: !!menuTap, showEnd, listProps, footerProps, tracked: withDummyPlayers(players)
                    }}
                    on={{
                        settings: () => setIsSettingsOpen(true),
                        invite: () => setIsShareOpen(true),
                        chat: () => setIsChatOpen(true),
                        // (placed by the button itself, whichever part of it was tapped)
                        menu: (event) => setMenuTap(new CustomEvent('menu', { detail: { ionShadowTarget: event.currentTarget } })),
                        scan: () => setIsTagScanOpen(true),
                        showCode: () => setIsTagCodeOpen(true),
                        hiderMode: chooseHiderMode,
                        openReplay: () => setReplayOf(game?.started_at ?? null),
                        closeReplay: () => setReplayOf(null)
                    }}
                />
            ) : (
                <>
                    <IonHeader>
                        <IonToolbar>
                            <IonTitle data-testid="lobby-title">{lobbyName}</IonTitle>
                            <IonButtons slot="end">
                                <IonButton
                                    data-testid="chat-btn"
                                    className="chat-btn"
                                    onClick={() => setIsChatOpen(true)}
                                    aria-label={unread ? `Chat, ${unread} new ${unread === 1 ? 'message' : 'messages'}` : 'Chat'}
                                >
                                    <IonIcon slot="icon-only" icon={chatbubbleOutline} />
                                    {unread > 0 && <span className="toolbar-badge" data-testid="chat-unread">{unread > 9 ? '9+' : unread}</span>}
                                </IonButton>
                                <IonButton data-testid="players-btn" onClick={() => setIsPlayersOpen(true)} aria-label="View players">
                                    <IonIcon slot="icon-only" icon={peopleOutline} />
                                </IonButton>
                                {/* What's done least shares one button: inviting, leaving, and for
                                    the host during a game, ending it */}
                                <IonButton
                                    data-testid="menu-btn"
                                    onClick={(event) => setMenuTap(event.nativeEvent)}
                                    aria-label={showEnd ? 'More: invite players, end the game, leave lobby' : 'More: invite players, leave lobby'}
                                    aria-haspopup="menu"
                                    aria-expanded={!!menuTap}
                                >
                                    <IonIcon slot="icon-only" icon={ellipsisHorizontal} />
                                </IonButton>
                            </IonButtons>
                        </IonToolbar>
                        {/* Banners live in the fixed header, so they can never overlap content */}
                        <ConnectionBanner connectionState={connectionState} lastSyncTime={lastSyncTime} gpsError={gpsError} gpsDenied={gpsDenied} />
                        {updateReady && phase !== PHASE.PLAYING && (
                            <div className="connection-banner update-banner" role="status" data-testid="update-banner">
                                <span>Update available ·</span>
                                <button type="button" className="link-button" onClick={applyAppUpdate}>Reload</button>
                            </div>
                        )}
                    </IonHeader>

                    <IonContent className="ion-padding lobby-content" data-testid="lobby-content">
                        <div className="lobby-body">
                            {phase === PHASE.LOBBY && (
                                <>
                                    <div className="lobby-body-top">
                                        <ProfileCard
                                            player={selfPlayer}
                                            avatar={avatars[selfPlayer?.player_id]}
                                            updatePlayer={updatePlayer}
                                            setAvatar={setAvatar}
                                        />
                                        <SettingsRow settings={settings} isHost={isHost} onOpen={() => setIsSettingsOpen(true)} />
                                    </div>
                                    <div className="lobby-body-main">
                                        <PlayerListCard
                                            title="Players" count={everyone.length} emptyText="" testIds={LOBBY_LIST_IDS}
                                            action={(
                                                <button type="button" className="inline-action" data-testid="quick-invite" onClick={() => setIsShareOpen(true)}>
                                                    <IonIcon icon={qrCodeOutline} aria-hidden="true" /> Invite
                                                </button>
                                            )}
                                        >
                                            <LobbyPlayers {...listProps} />
                                        </PlayerListCard>
                                    </div>
                                </>
                            )}

                            {phase === PHASE.PLAYING && (
                                <>
                                    <div className="lobby-body-top">
                                        <GameStatusCard
                                            game={game}
                                            settings={settings}
                                            isSeeker={isSeeker}
                                            location={currentLocation}
                                            clockOffset={clockOffset}
                                            onOpenMap={settings?.geofence ? () => setIsSettingsOpen(true) : undefined}
                                        />
                                        {hasAbilities && <AbilitiesMenu jam={jam} clockOffset={clockOffset} startJam={startJam} />}
                                    </div>
                                    <div className="lobby-body-main">
                                        {isSeeker ? (
                                            <SeekerView
                                                players={withDummyPlayers(players)}
                                                avatars={avatars}
                                                currentLocation={currentLocation}
                                                playArea={settings?.geofence?.points ?? null}
                                            />
                                        ) : (
                                            <HiderView
                                                mode={hiderMode}
                                                chooseMode={chooseHiderMode}
                                                seekerInfo={seekerInfo}
                                                // How vaguely the seekers see this player (0: exactly)
                                                seenWithin={selfPlayer?.uncertainty_m ?? null}
                                                // While their jam runs: until when, by the server's clock
                                                jammedUntil={selfPlayer?.jammed_until ?? null}
                                                clockOffset={clockOffset}
                                                // For the map of the hiders' own side
                                                self={selfPlayer}
                                                players={players}
                                                currentLocation={currentLocation}
                                                playArea={settings?.geofence?.points ?? null}
                                            />
                                        )}
                                    </div>
                                </>
                            )}

                            {phase === PHASE.ENDED && !showReplay && (
                                <div className="lobby-body-main">
                                    <GameOverCard game={game} players={everyone} />
                                    <ReplayRow onOpen={() => setReplayOf(game?.started_at ?? null)} />
                                </div>
                            )}

                            {/* The page after the results: the game, played back on a map */}
                            {showReplay && (
                                <div className="lobby-body-main">
                                    <Replay
                                        game={game}
                                        playArea={settings?.geofence?.points ?? null}
                                        players={everyone}
                                        selfId={selfPlayer?.player_id}
                                        getReplay={getReplay}
                                        onBack={() => setReplayOf(null)}
                                    />
                                </div>
                            )}
                        </div>
                    </IonContent>

                    {phase === PHASE.PLAYING && !isSeeker && (
                        <IonFooter className="phase-footer-bar">
                            <FoundFooter
                                onMap={hiderMode === 'map'}
                                game={game}
                                settings={settings}
                                location={currentLocation}
                                seekerInfo={seekerInfo}
                                clockOffset={clockOffset}
                                isBusy={isTagging}
                                onScan={() => setIsTagScanOpen(true)}
                            />
                        </IonFooter>
                    )}

                    {phase === PHASE.PLAYING && isSeeker && (
                        <IonFooter className="phase-footer-bar">
                            <TagFooter game={game} clockOffset={clockOffset} onShowCode={() => setIsTagCodeOpen(true)} />
                        </IonFooter>
                    )}

                    {phase !== PHASE.PLAYING && (
                        <IonFooter className="phase-footer-bar">
                            <PhaseFooter {...footerProps} />
                        </IonFooter>
                    )}
                </>
            )}

            <IonPopover
                isOpen={!!menuTap}
                event={menuTap}
                onDidDismiss={() => setMenuTap(null)}
                dismissOnSelect
                arrow={false}
                // (the new design's button for it is at the bottom left)
                side={newDesign ? 'top' : 'bottom'}
                alignment={newDesign ? 'start' : 'end'}
                className="lobby-menu"
                data-testid="lobby-menu"
            >
                <IonList lines="full" className="lobby-menu-list">
                    {/* Before a game the new design's page is the list of players itself */}
                    {newDesign && phase !== PHASE.LOBBY && (
                        <IonItem button detail={false} data-testid="players-btn" onClick={() => setIsPlayersOpen(true)}>
                            <IonIcon slot="start" icon={peopleOutline} aria-hidden="true" />
                            <IonLabel>Players</IonLabel>
                        </IonItem>
                    )}
                    <IonItem button detail={false} data-testid="invite-btn" onClick={() => setIsShareOpen(true)}>
                        <IonIcon slot="start" icon={qrCodeOutline} aria-hidden="true" />
                        <IonLabel>Invite players</IonLabel>
                    </IonItem>
                    {showEnd && (
                        <IonItem button detail={false} data-testid="end-game-btn" onClick={() => setIsEndConfirmOpen(true)}>
                            <IonIcon slot="start" icon={stopCircleOutline} aria-hidden="true" />
                            <IonLabel>End game</IonLabel>
                        </IonItem>
                    )}
                    <IonItem button detail={false} lines="none" className="lobby-menu-leave" data-testid="leave-btn" onClick={() => setIsLeaveConfirmOpen(true)}>
                        <IonIcon slot="start" icon={exitOutline} aria-hidden="true" />
                        <IonLabel>Leave lobby</IonLabel>
                    </IonItem>
                </IonList>
            </IonPopover>

            <IonToast
                isOpen={!!notice}
                message={notice}
                duration={3500}
                position="top"
                cssClass="found-toast"
                onDidDismiss={() => setNotice('')}
            />

            <IonAlert
                isOpen={isLeaveConfirmOpen}
                cssClass="leave-alert"
                header="Leave lobby?"
                message={`${isHost ? 'Another player takes over as host. ' : ''}Rejoin from Home while the lobby is open.`}
                buttons={[
                    { text: 'Cancel', role: 'cancel' },
                    { text: 'Leave', role: 'destructive', handler: handleLeave }
                ]}
                onDidDismiss={() => setIsLeaveConfirmOpen(false)}
            />

            <IonAlert
                isOpen={isEndConfirmOpen}
                cssClass="end-alert"
                header="End the game?"
                message="Ends play for everyone and shows results."
                buttons={[
                    { text: 'Keep playing', role: 'cancel' },
                    { text: 'End game', role: 'destructive', handler: handleEndGame }
                ]}
                onDidDismiss={() => setIsEndConfirmOpen(false)}
            />

            <SettingsSheet
                isOpen={isSettingsOpen}
                onClose={() => setIsSettingsOpen(false)}
                settings={settings}
                isHost={isHost}
                canEdit={phase === PHASE.LOBBY}
                currentLocation={currentLocation}
                onRequestLocation={() => setLocationAsked(true)}
                updateSettings={hostActions.updateSettings}
            />

            {/* (each closes by itself if the game ends, or the host moves this player across) */}
            <TagCodeModal
                code={tagCode}
                isOpen={isTagCodeOpen && phase === PHASE.PLAYING && isSeeker}
                onClose={() => setIsTagCodeOpen(false)}
            />
            <TagScanner
                isOpen={isTagScanOpen && phase === PHASE.PLAYING && !isSeeker}
                onClose={() => setIsTagScanOpen(false)}
                location={currentLocation}
                declareFound={declareFound}
                onBusy={setIsTagging}
            />

            <ShareModal lobbyId={lobbyId} isOpen={isShareOpen} onClose={() => setIsShareOpen(false)} />

            <ChatModal
                isOpen={isChatOpen}
                onClose={() => setIsChatOpen(false)}
                lobbyId={lobbyId}
                tab={chatTab}
                onTab={setChatTab}
                side={side}
                messages={shownChat}
                unreadElsewhere={unreadIn(chatTab === 'all' ? 'side' : 'all')}
                players={everyone}
                selfId={selfPlayer?.player_id}
                // In a side's own chat everyone is on the one side
                showRoles={phase === PHASE.PLAYING && chatTab === 'all'}
                sendChat={(text, image, replyTo) => sendChat(text, image, chatTab === 'side' ? side : EVERYONE, replyTo)}
                reactChat={reactChat}
            />

            <PlayerTableModal
                isOpen={isPlayersOpen}
                onClose={() => setIsPlayersOpen(false)}
                showFreshness={phase === PHASE.PLAYING}
                {...listProps}
            />

            <IonToast isOpen={!!error} message={error} duration={4000} onDidDismiss={() => setError('')} />
        </IonPage>
    );
}

export default LobbyFound;
