import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

/** A QR code saying `text`, drawn on the phone itself (no network) */
function QrCode({ text, alt, testId })
{
    const [dataUrl, setDataUrl] = useState(null);

    useEffect(() =>
    {
        let cancelled = false;
        setDataUrl(null);
        if (!text) return undefined;

        // (drawn at twice the size it's shown, to stay sharp)
        QRCode.toDataURL(text, { width: 480, margin: 1, color: { dark: '#1a1a1a', light: '#ffffff' } })
            .then((url) => { if (!cancelled) setDataUrl(url); })
            .catch((error) => { console.error('Failed to render QR code:', error); });

        return () => { cancelled = true; };
    }, [text]);

    return (
        <div className="share-qr">
            {dataUrl
                ? <img data-testid={testId} src={dataUrl} alt={alt} />
                : <div className="share-qr-placeholder">Generating…</div>}
        </div>
    );
}

export default QrCode;
