import { useNavigate } from 'react-router-dom';
import { IonButton, IonContent, IonIcon, IonInput, IonPage, IonToast } from '@ionic/react';
import { qrCodeOutline, settingsOutline } from 'ionicons/icons';
import QrScanModal from '../components/QrScanModal';
import ScrollList from '../components/ScrollList';
import useHome, { PHASE_NAMES } from '../hooks/useHome';
import { APP_VERSION, formatVersion } from '../utils/version';
import { applyAppUpdate } from '../utils/appUpdate';

/** The needle from the app's icon, drawn large: it swings onto the hider as the page opens */
function Needle()
{
    return (
        <div className="nd-needle-room" aria-hidden="true">
            <svg className="nd-needle" viewBox="38 14 146 146">
                <circle className="nd-needle-hider" cx="170" cy="30" r="13" />
                <g className="nd-needle-swing">
                    <path className="nd-needle-tip" d="M100 20 L124 100 L76 100 Z" />
                    <path className="nd-needle-tail" d="M100 180 L124 100 L76 100 Z" />
                    <circle className="nd-needle-hub" cx="100" cy="100" r="9" />
                </g>
            </svg>
        </div>
    );
}

/** Home: the game's mark, then every way in, each one line, at the thumb */
function NewHome()
{
    const {
        newLobbyName, setNewLobbyName, joinLobbyId, setJoinLobbyId, joining, isCreating, isScannerOpen, setIsScannerOpen,
        toast, setToast, serverVersion, outOfStep, updateReady, rejoinable, createLobbyClick, joinLobbyClick, rejoin, handleScan
    } = useHome();
    const navigate = useNavigate();
    // The one filled button is what's likeliest: on with what's being typed, or back into a game
    const lead = joining ? 'join' : newLobbyName.trim() || !rejoinable.length ? 'create' : 'rejoin';
    const enter = (action) => (e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && !isCreating) action(); };

    return (
        <IonPage className="home-page" data-testid="home-page">
            <IonContent className="nd-content home-content">
                <div className="nd-home">
                    <h1 className="nd-wordmark">Manhunt</h1>
                    <Needle />
                    {rejoinable.length > 0 && (
                        <section className="nd-rejoin rejoin-card" data-testid="rejoin-card">
                            <h2 className="nd-section">Rejoin a game</h2>
                            <ScrollList className="rejoin-list" label="Lobbies to rejoin">
                                {rejoinable.map((lobby) => (
                                    <li key={lobby.lobby_id} className="rejoin-row" data-testid="rejoin-row" data-lobby={lobby.lobby_id}>
                                        <div className="rejoin-words">
                                            <p className="rejoin-name">{lobby.lobby_name}</p>
                                            <p className="rejoin-about">{PHASE_NAMES[lobby.phase]}</p>
                                        </div>
                                        <IonButton
                                            className={lead === 'rejoin' ? 'nd-lead' : ''}
                                            data-testid="home-rejoin-btn"
                                            aria-label={`Rejoin ${lobby.lobby_name}`}
                                            onClick={() => rejoin(lobby)}
                                        >
                                            Rejoin
                                        </IonButton>
                                    </li>
                                ))}
                            </ScrollList>
                        </section>
                    )}
                    <div className="nd-way">
                        <IonInput
                            data-testid="create-name-input"
                            placeholder="Lobby name"
                            aria-label="Lobby name"
                            enterkeyhint="go"
                            onKeyDown={enter(createLobbyClick)}
                            value={newLobbyName}
                            onIonInput={(e) => setNewLobbyName(e.detail.value ?? '')}
                        />
                        <IonButton className={lead === 'create' ? 'nd-lead' : ''} data-testid="create-btn" onClick={createLobbyClick} disabled={isCreating}>
                            {isCreating ? 'Creating…' : 'Create'}
                        </IonButton>
                    </div>
                    <div className="nd-way">
                        <IonInput
                            data-testid="join-id-input"
                            placeholder="Lobby ID or link"
                            aria-label="Lobby ID or invite link"
                            enterkeyhint="go"
                            onKeyDown={enter(joinLobbyClick)}
                            value={joinLobbyId}
                            onIonInput={(e) => setJoinLobbyId(e.detail.value ?? '')}
                        />
                        <IonButton className={lead === 'join' ? 'nd-lead' : ''} data-testid="join-btn" onClick={joinLobbyClick}>Join</IonButton>
                    </div>
                    <div className="nd-home-foot">
                        <button type="button" className="nd-context-btn" data-testid="scan-qr-btn" onClick={() => setIsScannerOpen(true)}>
                            <IonIcon icon={qrCodeOutline} aria-hidden="true" />
                            Scan to join
                        </button>
                        <button type="button" className="nd-context-btn" data-testid="open-settings" onClick={() => navigate('/settings')}>
                            <IonIcon icon={settingsOutline} aria-hidden="true" />
                            Settings
                        </button>
                    </div>
                    <footer className="home-version" data-testid="app-version">
                        <p>{formatVersion(APP_VERSION)}</p>
                        {updateReady ? (
                            <p className="home-version-update" data-testid="update-ready">
                                Update available ·{' '}
                                <button type="button" className="link-button" onClick={applyAppUpdate}>Reload now</button>
                            </p>
                        ) : outOfStep && (
                            <p className="home-version-warning" data-testid="version-mismatch">
                                Server version {serverVersion.build ?? '?'} ({serverVersion.commit}). Reload to update.
                            </p>
                        )}
                    </footer>
                </div>

                <QrScanModal isOpen={isScannerOpen} onClose={() => setIsScannerOpen(false)} onScan={handleScan} />
                <IonToast isOpen={!!toast} message={toast} duration={2500} onDidDismiss={() => setToast('')} />
            </IonContent>
        </IonPage>
    );
}

export default NewHome;
