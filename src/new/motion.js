// How the new design moves between its views. Everything here is skipped
// while motion is reduced (utils/accessibility.js).
import { useLayoutEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import { getReduceMotion } from '../utils/accessibility';

const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';

/**
 * Change the view so that what is on both sides of the change travels from
 * one place to the other: the distance in a hider's row becomes the one in
 * the middle of the dial. What travels is named in new.css
 * (view-transition-name); the old view fades out as a picture over the new
 * one, which is live from the start, so a tap meant for it lands. Without
 * support for view transitions, or with motion reduced, the change is simply
 * made.
 */
export function morph(update)
{
    if (getReduceMotion() || !document.startViewTransition || document.visibilityState !== 'visible') return update();
    // The view on its way out has a name only while its picture is taken
    const root = document.documentElement;
    root.dataset.leaving = '';
    const transition = document.startViewTransition(() => { delete root.dataset.leaving; flushSync(update); });
    // Skipped (a second tap, a hidden tab): the change itself is still made
    transition.ready.catch(() => {});
    transition.finished.catch(() => {});
}

/** Moves something from `from` pixels off its place into it, when the layout round it has changed at once */
export function slide(element, from)
{
    if (!element || !from || getReduceMotion()) return;
    element.animate({ transform: [`translateY(${from}px)`, 'none'] }, { duration: 300, easing: EASE });
}

/**
 * Rows that glide to their new places when a list changes order or loses
 * one, and fade in when they're new. Each row has a `data-glide` key.
 * Returns the ref for the list.
 */
export function useGlide()
{
    const listRef = useRef(null);
    const tops = useRef(new Map());
    const orderRef = useRef('');
    useLayoutEffect(() =>
    {
        const before = tops.current;
        const after = new Map();
        for (const row of listRef.current?.querySelectorAll('[data-glide]') ?? []) after.set(row.dataset.glide, row);
        tops.current = new Map([...after].map(([key, row]) => [key, row.offsetTop]));
        // (rows also move when the screen changes size: they're simply there)
        const order = [...after.keys()].join();
        const same = order === orderRef.current;
        orderRef.current = order;
        if (same || !before.size || getReduceMotion()) return;
        for (const [key, row] of after)
        {
            const was = before.get(key);
            const moved = was - row.offsetTop;
            if (was === undefined) row.animate({ opacity: [0, 1] }, { duration: 300, easing: EASE });
            else if (moved) row.animate({ transform: [`translateY(${moved}px)`, 'none'] }, { duration: 300, easing: EASE });
        }
    });
    return listRef;
}
