import { IonContent, IonFooter, IonHeader, IonIcon } from '@ionic/react';
import { chatbubbleOutline, menuOutline, optionsOutline, qrCodeOutline } from 'ionicons/icons';
import ConnectionBanner from '../components/ConnectionBanner';
import { FoundFooter, PhaseFooter, SettingsRow, TagFooter } from '../components/GamePanels';
import LobbyPlayers from '../components/LobbyPlayers';
import ProfileCard from '../components/ProfileCard';
import Replay from '../components/Replay';
import { PHASE } from '../hooks/useLobbySocket';
import { applyAppUpdate } from '../utils/appUpdate';
import AreaPreview from './AreaPreview';
import NewHider from './NewHider';
import NewResults from './NewResults';
import NewSeeker from './NewSeeker';
import { GameStrip, OutsideBand } from './Strip';
import { morph } from './motion';

/** One of the two small buttons either side of the dock's main one */
function DockButton({ icon, label, count = 0, ...props })
{
    return (
        <button type="button" className="nd-dock-btn" {...props}>
            <span className="nd-dock-icon">
                <IonIcon icon={icon} aria-hidden="true" />
                {count > 0 && <span className="toolbar-badge" data-testid="chat-unread">{count > 9 ? '9+' : count}</span>}
            </span>
            {label}
        </button>
    );
}

/**
 * The lobby and the game in the new design. Three parts, the same in every
 * phase: a strip that only tells (top), the one thing the screen is about
 * (middle), and what there is to press (the dock, under the thumb), whose
 * buttons never move. LobbyFound keeps the state and the sheets for both
 * designs: `lobby` is the lobby's hook, `room` what the page knows, and `on`
 * what the buttons do.
 */
function NewLobby({ lobby, room, on })
{
    const {
        lobbyName, selfPlayer, players, phase, isHost, settings, game, seekerInfo, jam, avatars, clockOffset,
        connectionState, lastSyncTime, updatePlayer, setAvatar, startJam, getReplay
    } = lobby;
    const {
        everyone, isSeeker, location, gpsError, gpsDenied, unread, showReplay, updateReady, hiderMode, isTagging,
        isMenuOpen, showEnd, listProps, footerProps, tracked
    } = room;
    const playArea = settings?.geofence?.points ?? null;
    const playing = phase === PHASE.PLAYING;
    const openArea = settings?.geofence ? on.settings : undefined;

    return (
        <>
            <IonHeader className="nd-head">
                {playing ? (
                    <GameStrip game={game} settings={settings} isSeeker={isSeeker} location={location} clockOffset={clockOffset} onOpenMap={openArea} />
                ) : (
                    <div className="nd-strip">
                        <div className="nd-strip-row">
                            <h1 className="nd-title" data-testid="lobby-title">{lobbyName}</h1>
                            {phase === PHASE.ENDED && <span className="nd-edge">Game over</span>}
                        </div>
                    </div>
                )}
                <ConnectionBanner connectionState={connectionState} lastSyncTime={lastSyncTime} gpsError={gpsError} gpsDenied={gpsDenied} />
                {updateReady && !playing && (
                    <div className="connection-banner update-banner" role="status" data-testid="update-banner">
                        <span>Update available ·</span>
                        <button type="button" className="link-button" onClick={applyAppUpdate}>Reload</button>
                    </div>
                )}
                {playing && <OutsideBand settings={settings} location={location} onOpenMap={openArea} />}
            </IonHeader>

            <IonContent className="nd-content" scrollY={false} data-testid="lobby-content">
                {/* (keyed, so each phase, and changing sides, comes in afresh) */}
                <div className="nd-stage" key={`${phase}${playing ? isSeeker : ''}`}>
                    {phase === PHASE.LOBBY && (
                        <>
                            <div className="nd-lobby">
                                {playArea?.length >= 3 && <AreaPreview points={playArea} onOpen={on.settings} />}
                                <div className="nd-players" data-testid="lobby-players-card">
                                    <h2 className="nd-section" data-testid="lobby-players-title">
                                        {everyone.length} {everyone.length === 1 ? 'player' : 'players'}
                                    </h2>
                                    <LobbyPlayers
                                        {...listProps}
                                        selfRow={(
                                            <ProfileCard
                                                player={selfPlayer}
                                                avatar={avatars[selfPlayer?.player_id]}
                                                updatePlayer={updatePlayer}
                                                setAvatar={setAvatar}
                                            />
                                        )}
                                    />
                                </div>
                            </div>
                            <div className="nd-context">
                                <SettingsRow settings={settings} isHost={isHost} onOpen={on.settings} icon={optionsOutline} />
                                <button type="button" className="nd-context-btn" data-testid="quick-invite" onClick={on.invite}>
                                    <IonIcon icon={qrCodeOutline} aria-hidden="true" />
                                    <span className="nd-word">Invite</span>
                                </button>
                            </div>
                        </>
                    )}

                    {playing && isSeeker && (
                        <NewSeeker players={tracked} avatars={avatars} currentLocation={location} playArea={playArea} />
                    )}

                    {playing && !isSeeker && (
                        <NewHider
                            mode={hiderMode}
                            chooseMode={on.hiderMode}
                            seekerInfo={seekerInfo}
                            // How vaguely the seekers see this player (0: exactly)
                            seenWithin={selfPlayer?.uncertainty_m ?? null}
                            // While their jam runs: until when, by the server's clock
                            jammedUntil={selfPlayer?.jammed_until ?? null}
                            clockOffset={clockOffset}
                            self={selfPlayer}
                            players={players}
                            avatars={avatars}
                            currentLocation={location}
                            playArea={playArea}
                            jam={jam}
                            startJam={startJam}
                        />
                    )}

                    {phase === PHASE.ENDED && !showReplay && (
                        <NewResults game={game} players={everyone} avatars={avatars} onReplay={() => morph(on.openReplay)} />
                    )}
                    {phase === PHASE.ENDED && showReplay && (
                        <Replay
                            game={game}
                            playArea={playArea}
                            players={everyone}
                            selfId={selfPlayer?.player_id}
                            getReplay={getReplay}
                            onBack={() => morph(on.closeReplay)}
                        />
                    )}
                </div>
            </IonContent>

            <IonFooter className="phase-footer-bar nd-dock">
                <DockButton
                    icon={menuOutline}
                    label="Menu"
                    data-testid="menu-btn"
                    onClick={on.menu}
                    aria-label={showEnd ? 'Menu: players, invite, end the game, leave lobby' : 'Menu: invite players, leave lobby'}
                    aria-haspopup="menu"
                    aria-expanded={isMenuOpen}
                />
                {playing && !isSeeker && (
                    <FoundFooter
                        // (the map's own line says how near the seekers are)
                        onMap={false}
                        game={game}
                        settings={settings}
                        location={location}
                        seekerInfo={seekerInfo}
                        clockOffset={clockOffset}
                        isBusy={isTagging}
                        onScan={on.scan}
                    />
                )}
                {playing && isSeeker && <TagFooter game={game} clockOffset={clockOffset} onShowCode={on.showCode} />}
                {!playing && <PhaseFooter {...footerProps} />}
                <DockButton
                    icon={chatbubbleOutline}
                    label="Chat"
                    count={unread}
                    data-testid="chat-btn"
                    onClick={on.chat}
                    aria-label={unread ? `Chat, ${unread} new ${unread === 1 ? 'message' : 'messages'}` : 'Chat'}
                />
            </IonFooter>
        </>
    );
}

export default NewLobby;
