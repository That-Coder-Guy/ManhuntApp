/** "≈ 161 m" with the sign and the unit smaller than the number: what's read at arm's length is the number */
function Figure({ text })
{
    const [, sign, number, unit] = /^(\D*?)([\d.,]*)(\D*)$/.exec(text) ?? [null, '', text, ''];
    if (!number) return text;
    return (
        <>
            {sign && <span className="nd-figure-small">{sign}</span>}
            {number}
            {unit && <span className="nd-figure-small">{unit}</span>}
        </>
    );
}

export default Figure;
