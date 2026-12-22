// Which of the app's two designs is shown (the Settings page): the classic
// one, or the new one. Kept on this phone and put on the root element as
// .design-new, which src/new/new.css hangs from; the screens that are laid
// out differently ask useNewDesign(). Both designs share everything else:
// the hooks, the server's data, the sheets and the settings.
import { useSyncExternalStore } from 'react';

const DESIGN_KEY = 'manhunt.design';

const listeners = new Set();
const subscribe = (listener) => { listeners.add(listener); return () => listeners.delete(listener); };

/** Whether the new design is on. Until a player chooses, it's the classic one */
export function isNewDesign()
{
    try { return localStorage.getItem(DESIGN_KEY) === 'new'; } catch { return false; }
}

function apply()
{
    if (typeof document === 'undefined') return;
    document.documentElement.classList.toggle('design-new', isNewDesign());
}

export function setNewDesign(on)
{
    try { localStorage.setItem(DESIGN_KEY, on ? 'new' : 'classic'); } catch { /* not remembered */ }
    apply();
    listeners.forEach((listener) => listener());
}

/** Apply the saved choice (once, at start-up, before anything is drawn) */
export const initDesign = apply;

/** [on, setOn] */
export function useNewDesign()
{
    return [useSyncExternalStore(subscribe, isNewDesign, () => false), setNewDesign];
}
