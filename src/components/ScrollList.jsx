import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';

// The bar never gets shorter than this, however long the list
const MIN_THUMB_PX = 24;

/**
 * A list that scrolls in whatever room it is given, and shows when it does:
 * a thin bar at the side while any of it is out of sight, and a fade at the
 * edge with more past it. (Phones show their own bar only during a scroll,
 * and iPhones don't let a page style it.) `children` are the `<li>`s.
 */
function ScrollList({ className = '', label, children })
{
    const frameRef = useRef(null);
    const listRef = useRef(null);

    // Straight to the element: a scroll mustn't render anything
    const measure = useCallback(() =>
    {
        const frame = frameRef.current;
        const list = listRef.current;
        if (!frame || !list) return;
        const hidden = list.scrollHeight - list.clientHeight;
        const scrolls = hidden > 1; // (a part of a pixel isn't an item out of sight)
        // An iPhone's bounce goes past both ends
        const top = Math.min(Math.max(list.scrollTop, 0), Math.max(hidden, 0));
        const thumb = Math.max(MIN_THUMB_PX, list.clientHeight ** 2 / (list.scrollHeight || 1));
        frame.toggleAttribute('data-scrolls', scrolls);
        frame.toggleAttribute('data-more-above', scrolls && top > 1);
        frame.toggleAttribute('data-more-below', scrolls && hidden - top > 1);
        frame.style.setProperty('--thumb-height', `${thumb}px`);
        frame.style.setProperty('--thumb-top', `${scrolls ? (top / hidden) * (list.clientHeight - thumb) : 0}px`);
    }, []);

    // Its room changes with the screen, and its length with the items and text size
    useEffect(() =>
    {
        const watcher = new ResizeObserver(measure);
        watcher.observe(listRef.current);
        for (const item of listRef.current.children) watcher.observe(item);
        return () => watcher.disconnect();
    }, [measure, children]);
    useLayoutEffect(measure);

    return (
        <div ref={frameRef} className="scroll-list">
            <ul ref={listRef} className={className} tabIndex={0} aria-label={label} onScroll={measure}>
                {children}
            </ul>
            <span className="scroll-list-thumb" data-testid="scroll-thumb" aria-hidden="true" />
        </div>
    );
}

export default ScrollList;
