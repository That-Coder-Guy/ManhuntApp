import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { createMap, toLatLng, watchSize, PLAY_AREA_COLOUR } from '../utils/leafletBase';

/**
 * The play area cut out of the map: the shape everyone will play in, on the
 * lobby screen. It only shows; a tap opens the game settings, where the area
 * is drawn and the map moves.
 */
function AreaPreview({ points, onOpen })
{
    const mapRef = useRef(null);
    const outlineRef = useRef(null);
    const shapeRef = useRef(null);
    // Every update of the lobby brings the same corners in a new array: the
    // map is only made again when they really change
    const corners = JSON.stringify(points.map(toLatLng));

    useEffect(() =>
    {
        const container = mapRef.current;
        const area = JSON.parse(corners);
        const map = createMap(container, {
            zoomControl: false, dragging: false, touchZoom: false, scrollWheelZoom: false, doubleClickZoom: false,
            boxZoom: false, keyboard: false, zoomAnimation: false, fadeAnimation: false, zoomSnap: 0.1
        });
        // The map is clipped to the area's shape, and the same shape is its outline
        const cut = () =>
        {
            const { x: width, y: height } = map.getSize();
            if (!width || !height) return;
            map.fitBounds(L.latLngBounds(area), { paddingTopLeft: [6, 6], paddingBottomRight: [6, 22], animate: false });
            const shape = area.map((corner) => map.latLngToContainerPoint(corner));
            container.style.clipPath = `polygon(${shape.map(({ x, y }) => `${x}px ${y}px`).join(',')})`;
            outlineRef.current?.setAttribute('viewBox', `0 0 ${width} ${height}`);
            shapeRef.current?.setAttribute('points', shape.map(({ x, y }) => `${x},${y}`).join(' '));
        };
        map.on('resize', cut);
        const stopWatching = watchSize(map, container, { current: null });
        cut();
        return () => { stopWatching(); map.remove(); };
    }, [corners]);

    return (
        <div className="nd-area">
            <div ref={mapRef} className="nd-area-map play-area-map" aria-hidden="true" />
            <svg ref={outlineRef} aria-hidden="true">
                <polygon ref={shapeRef} fill="none" stroke={PLAY_AREA_COLOUR} strokeWidth="2.5" strokeLinejoin="round" />
            </svg>
            <button type="button" className="nd-area-open" onClick={onOpen} aria-label="View the play area" data-testid="area-preview" />
            {/* (the map's own credit would be cut off with the map) */}
            <a className="nd-area-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a>
        </div>
    );
}

export default AreaPreview;
