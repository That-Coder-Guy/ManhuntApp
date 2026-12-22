// What a seeker's tag code says (components/Tagging.jsx). All capitals and
// digits, which a QR code holds in fewer, bigger squares: quicker to scan
const PREFIX = 'MANHUNT:TAG:';

export const tagCodeText = (code) => `${PREFIX}${code}`;

/** The code in what was scanned, or null when it is some other QR code (an invite, say) */
export function parseTagCode(text)
{
    const scanned = String(text ?? '').trim();
    const code = scanned.startsWith(PREFIX) ? scanned.slice(PREFIX.length) : '';
    return /^[0-9A-F]+$/.test(code) ? code : null;
}
