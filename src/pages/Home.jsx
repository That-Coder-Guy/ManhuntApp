import { useNavigate } from 'react-router-dom';
import {
    IonPage, IonHeader, IonToolbar, IonTitle, IonContent, IonButtons,
    IonCard, IonCardHeader, IonCardTitle, IonCardContent,
    IonInput, IonButton, IonIcon, IonToast
} from '@ionic/react';
import { qrCodeOutline, settingsOutline } from 'ionicons/icons';
import BrandMark from '../components/BrandMark.jsx';
import { APP_VERSION, formatVersion } from '../utils/version.js';
import { applyAppUpdate } from '../utils/appUpdate.js';
import QrScanModal from '../components/QrScanModal.jsx';
import ScrollList from '../components/ScrollList.jsx';
import useHome, { PHASE_NAMES } from '../hooks/useHome.js';
import { useNewDesign } from '../utils/design.js';
import NewHome from '../new/NewHome.jsx';

/** The home page, in the design chosen in Settings */
function Home()
{
    const [newDesign] = useNewDesign();
    return newDesign ? <NewHome /> : <ClassicHome />;
}

function ClassicHome()
{
    const {
        newLobbyName, setNewLobbyName, joinLobbyId, setJoinLobbyId, joining, isCreating, isScannerOpen, setIsScannerOpen,
        toast, setToast, serverVersion, outOfStep, updateReady, rejoinable, createLobbyClick, joinLobbyClick, rejoin, handleScan
    } = useHome();
    const navigate = useNavigate();

    return (
        <IonPage className="home-page" data-testid="home-page">
            <IonHeader>
                <IonToolbar>
                    <IonTitle>
                        <span className="brand">
                            <BrandMark />
                            Manhunt
                        </span>
                    </IonTitle>
                    <IonButtons slot="end">
                        <IonButton data-testid="open-settings" aria-label="Settings" onClick={() => navigate('/settings')}>
                            <IonIcon slot="icon-only" icon={settingsOutline} />
                        </IonButton>
                    </IonButtons>
                </IonToolbar>
            </IonHeader>
            <IonContent className="ion-padding home-content">
                <div className="home-center">
                <div className="home-cards">
                <IonCard>
                    <IonCardHeader>
                        <IonCardTitle>Start a game</IonCardTitle>
                    </IonCardHeader>
                    <IonCardContent>
                        <IonInput
                            data-testid="create-name-input"
                            className="field-input"
                            placeholder="Lobby name"
                            aria-label="Lobby name"
                            enterkeyhint="go"
                            onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && !isCreating) createLobbyClick(); }}
                            value={newLobbyName}
                            onIonInput={(e) => setNewLobbyName(e.detail.value ?? '')}
                        />
                        <IonButton
                            data-testid="create-btn"
                            expand="block"
                            className={joining ? "ion-margin-top button-secondary" : "ion-margin-top"}
                            onClick={createLobbyClick}
                            disabled={isCreating}
                        >
                            {isCreating ? 'Creating…' : 'Create lobby'}
                        </IonButton>
                    </IonCardContent>
                </IonCard>

                <IonCard>
                    <IonCardHeader className="join-heading">
                        <IonCardTitle>Join a game</IonCardTitle>
                        <button type="button" className="inline-action" data-testid="scan-qr-btn"
                            aria-label="Scan a lobby QR code" onClick={() => setIsScannerOpen(true)}>
                            <IonIcon icon={qrCodeOutline} aria-hidden="true" /> Scan QR
                        </button>
                    </IonCardHeader>
                    <IonCardContent>
                        <IonInput
                            data-testid="join-id-input"
                            className="field-input"
                            placeholder="Lobby ID or invite link"
                            aria-label="Lobby ID or invite link"
                            enterkeyhint="go"
                            onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && !isCreating) joinLobbyClick(); }}
                            value={joinLobbyId}
                            onIonInput={(e) => setJoinLobbyId(e.detail.value ?? '')}
                        />
                        <IonButton
                            data-testid="join-btn"
                            expand="block"
                            className={joining ? "ion-margin-top" : "ion-margin-top button-secondary"}
                            onClick={joinLobbyClick}
                        >
                            Join lobby
                        </IonButton>
                    </IonCardContent>
                </IonCard>

                {/* Lobbies this phone left, or dropped out of, that are still going.
                    The card grows into the room left on the screen; past that they scroll in it */}
                {rejoinable.length > 0 && (
                    <IonCard className="rejoin-card" data-testid="rejoin-card">
                        <IonCardHeader>
                            <IonCardTitle>Rejoin a game</IonCardTitle>
                        </IonCardHeader>
                        <IonCardContent>
                            <ScrollList className="rejoin-list" label="Lobbies to rejoin">
                                {rejoinable.map((lobby) => (
                                    <li key={lobby.lobby_id} className="rejoin-row" data-testid="rejoin-row" data-lobby={lobby.lobby_id}>
                                        <div className="rejoin-words">
                                            <p className="rejoin-name">{lobby.lobby_name}</p>
                                            <p className="rejoin-about">{PHASE_NAMES[lobby.phase]}</p>
                                        </div>
                                        <IonButton
                                            data-testid="home-rejoin-btn"
                                            aria-label={`Rejoin ${lobby.lobby_name}`}
                                            onClick={() => rejoin(lobby)}
                                        >
                                            Rejoin
                                        </IonButton>
                                    </li>
                                ))}
                            </ScrollList>
                        </IonCardContent>
                    </IonCard>
                )}
                </div>

                {/* Which update this is, so you can tell one has gone through */}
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

                <QrScanModal
                    isOpen={isScannerOpen}
                    onClose={() => setIsScannerOpen(false)}
                    onScan={handleScan}
                />

                <IonToast
                    isOpen={!!toast}
                    message={toast}
                    duration={2500}
                    onDidDismiss={() => setToast('')}
                />
            </IonContent>
        </IonPage>
    );
}

export default Home;
