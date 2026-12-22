import { useState } from 'react';
import {
    IonModal, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton,
    IonContent, IonItem, IonLabel, IonNote
} from '@ionic/react';
import QrCode from './QrCode';

/**
 * Invite sheet: QR code + copy-link + native share so friends can join a lobby
 * without typing a 36-character UUID.
 */
function ShareModal({ lobbyId, isOpen, onClose })
{
    const joinUrl = typeof window !== 'undefined'
        ? `${window.location.origin}/lobby/${encodeURIComponent(lobbyId)}`
        : '';

    const [copied, setCopied] = useState(false);
    const [idCopied, setIdCopied] = useState(false);

    const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

    async function copyToClipboard(text, setFlag)
    {
        try {
            await navigator.clipboard.writeText(text);
            setFlag(true);
            setTimeout(() => setFlag(false), 2000);
        } catch (error) {
            console.error('Clipboard write failed:', error);
        }
    }

    async function handleShare()
    {
        try {
            await navigator.share({
                title: 'Manhunt invite',
                text: 'Join my Manhunt game',
                url: joinUrl
            });
        } catch (error) {
            // AbortError just means the user dismissed the share sheet
            if (error?.name !== 'AbortError') {
                console.error('Share failed:', error);
            }
        }
    }

    return (
        <IonModal isOpen={isOpen} onDidDismiss={onClose} data-testid="share-modal">
            <IonHeader>
                <IonToolbar>
                    <IonTitle>Invite players</IonTitle>
                    <IonButtons slot="end">
                        <IonButton data-testid="share-close" onClick={onClose}>Close</IonButton>
                    </IonButtons>
                </IonToolbar>
            </IonHeader>
            <IonContent className="ion-padding">
                <p className="share-lede">
                    Scan the code or open the link to join
                </p>

                <QrCode text={joinUrl} alt="QR code to join the lobby" testId="share-qr-img" />

                <div className="ion-margin-top">
                    {canShare && (
                        <IonButton data-testid="share-native" expand="block" onClick={handleShare}>
                            Share link
                        </IonButton>
                    )}
                    <IonButton
                        data-testid="share-copy"
                        expand="block"
                        className={canShare ? 'button-secondary' : undefined}
                        onClick={() => copyToClipboard(joinUrl, setCopied)}
                    >
                        {copied ? 'Link copied' : 'Copy link'}
                    </IonButton>
                </div>

                <IonItem lines="none" className="ion-margin-top share-id-row">
                    <IonLabel>
                        <IonNote>Lobby ID</IonNote>
                        <p className="share-id-value" data-testid="share-id">{lobbyId}</p>
                    </IonLabel>
                    <IonButton
                        data-testid="share-id-copy"
                        slot="end"
                        fill="clear"
                        size="small"
                        onClick={() => copyToClipboard(lobbyId, setIdCopied)}
                    >
                        {idCopied ? 'Copied' : 'Copy'}
                    </IonButton>
                </IonItem>
            </IonContent>
        </IonModal>
    );
}

export default ShareModal;
