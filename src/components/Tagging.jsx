import { useState } from 'react';
import { IonModal, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonContent, IonToast } from '@ionic/react';
import QrCode from './QrCode';
import QrScanModal from './QrScanModal';
import { tagCodeText, parseTagCode } from '../utils/tagCode';

// Tagging takes both phones: the seeker shows their code, and the hider they
// caught scans it. These are the two sheets; the buttons that open them are
// the footers in GamePanels.jsx. Both stay mounted and close through `isOpen`,
// because a tag changes the hider's side, and their footer, at that moment

/** The seeker's own code, for the hider they caught to scan */
export function TagCodeModal({ code, isOpen, onClose })
{
    return (
        <IonModal isOpen={isOpen} onDidDismiss={onClose} data-testid="tag-code-modal">
            <IonHeader>
                <IonToolbar>
                    <IonTitle>Tag a hider</IonTitle>
                    <IonButtons slot="end">
                        <IonButton data-testid="tag-code-close" onClick={onClose}>Close</IonButton>
                    </IonButtons>
                </IonToolbar>
            </IonHeader>
            <IonContent className="ion-padding">
                <p className="share-lede">
                    Have the hider tap “Scan seeker’s code” and scan below.
                </p>
                <QrCode text={code ? tagCodeText(code) : null} alt="QR code that tags a hider" testId="tag-code-img" />
            </IonContent>
        </IonModal>
    );
}

/** The hider's side: scans the seeker's code and tells the server */
export function TagScanner({ isOpen, onClose, location, declareFound, onBusy })
{
    const [error, setError] = useState('');

    async function handleScan(text)
    {
        onClose();
        const code = parseTagCode(text);
        if (!code)
        {
            setError('That isn’t a seeker’s code. Ask the seeker to tap “Tag a hider”.');
            return;
        }
        onBusy(true);
        try {
            await declareFound(location, code);
        } catch (err) {
            setError(err.status === 'network_error'
                ? "Can’t reach the server. Check your connection."
                : err.message || 'That didn’t work. Try again.');
        } finally {
            onBusy(false);
        }
    }

    return (
        <>
            <QrScanModal
                isOpen={isOpen}
                onClose={onClose}
                onScan={handleScan}
                title="Scan code"
                hint="Point your camera at the seeker’s code under “Tag a hider”."
                // The way round a phone whose camera can't be used
                noCamera="Or ask the host to move you to the seekers."
            />
            <IonToast isOpen={!!error} message={error} duration={4000} onDidDismiss={() => setError('')} />
        </>
    );
}
