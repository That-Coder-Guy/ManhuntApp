import { useEffect, useRef, useState } from 'react';
import {
    IonModal, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonContent,
    IonList, IonItem, IonLabel, IonToggle, IonSelect, IonSelectOption, IonToast, IonSegment, IonSegmentButton
} from '@ionic/react';
import PlayAreaMap from './PlayAreaMap';
import {
    formatDuration, formatArea, jamSettings, alertDistance, seekerCount, FOUND_RANGE_DEFAULT_M, SEEKER_INFO_DEFAULT, HIDER_BLUR_DEFAULT_M
} from '../utils/game';
import { polygonArea, polygonProblem, POLYGON_LIMITS } from '../../shared/geofence.js';
import { getReduceMotion } from '../utils/accessibility';

// How many players seek; the rest hide
const SEEKER_COUNTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const TIME_LIMITS_MIN = [0, 10, 15, 20, 30, 45, 60, 90, 120];
const HEAD_STARTS_S = [0, 30, 60, 120, 180, 300];
const FOUND_RANGES_M = [10, 25, 50, 75, 100, 150, 200, 300];
const ALERT_DISTANCES_M = [25, 50, 75, 100, 150, 200, 300, 500];
// How far off a still hider is shown to seekers; 0 is always exact
const HIDER_BLURS_M = [0, 25, 50, 100, 150, 200, 300];
const JAM_DURATIONS_S = [15, 30, 45, 60, 120, 180, 300];
const JAM_CHARGES_MIN = [1, 2, 5, 10, 15, 20, 30, 45, 60];

// What hiders learn about the seekers during a game
const SEEKER_INFO_OPTIONS = [
    { value: 'distance', label: 'Distance' },
    { value: 'nearby', label: 'Nearby alert' },
    { value: 'none', label: 'Nothing' },
];
const SEEKER_INFO_NOTES = {
    distance: 'Hiders see how far away the nearest seeker is, but not which way.',
    nearby: 'Hiders are only told when a seeker is near, not how close or which way.',
    none: 'Hiders get no information about the seekers.',
};

// The sheet's three parts, in order: what goes for everyone, then each side's own
const SECTIONS = [
    { id: 'global', title: 'Global', about: 'The rules everyone plays by' },
    { id: 'seekers', title: 'Seekers', about: 'Who seeks, and how they see the hiders' },
    { id: 'hiders', title: 'Hiders', about: 'What hiders know, and how they can vanish' },
];

/** One part of the sheet: its name, who it is about, and its settings in one card */
function Section({ section, onRef, children, after })
{
    return (
        <section className="settings-group" data-testid={`settings-${section.id}`} ref={onRef} aria-labelledby={`settings-${section.id}-title`}>
            <h3 className="settings-group-title" id={`settings-${section.id}-title`}>{section.title}</h3>
            <p className="settings-group-about">{section.about}</p>
            <IonList inset className="settings-list game-settings-list">{children}</IonList>
            {after}
        </section>
    );
}

/**
 * A setting chosen from a list. Its name is given as the select's own label
 * element, not its `label` text: that one is cut short when the row is narrow
 * (a small phone, large text), and this one wraps onto a second line, leaving
 * the value whole (index.css, .setting-name)
 */
function Choice({ label, children, ...props })
{
    return (
        <IonSelect {...props}>
            <span slot="label" className="setting-name">{label}</span>
            {children}
        </IonSelect>
    );
}

/** One setting: its control in a row and, under it, what the choice means in a sentence */
function Setting({ help, helpTestId, children })
{
    // A tap on the sentence works the control, as a tap on its row does
    const tapHelp = (e) =>
    {
        const control = e.currentTarget.parentElement.querySelector('ion-select, ion-toggle');
        if (control && !control.disabled) control.click();
    };
    return (
        <div className="setting">
            <IonItem lines="none">{children}</IonItem>
            <p className="setting-help" data-testid={helpTestId} onClick={tapHelp}>{help}</p>
        </div>
    );
}

/**
 * Game settings, in three parts: Global, Seekers and Hiders. The host edits a
 * draft and saves it; everyone else sees the same sheet read-only. The server
 * validates again regardless.
 */
function SettingsSheet({ isOpen, onClose, settings, isHost, canEdit, currentLocation, onRequestLocation, updateSettings })
{
    const [draft, setDraft] = useState(settings);
    const [isSaving, setIsSaving] = useState(false);
    const [error, setError] = useState('');

    const mapRef = useRef(null);
    // Each corner change is kept, so Undo can step back through them
    const [history, setHistory] = useState([]);

    // The bar under the title: which part is being read, and a tap to go to one
    const contentRef = useRef(null);
    const scrollerRef = useRef(null);
    const sectionRefs = useRef({});
    const [current, setCurrent] = useState(SECTIONS[0].id);
    // A tap on the bar has chosen the part: the scroll that takes the sheet
    // there doesn't choose again, until the player scrolls it themselves
    const heldRef = useRef(false);

    const editable = isHost && canEdit;
    const fence = draft?.geofence ?? null;
    const fenceOn = fence !== null;
    const points = fence?.points ?? [];
    const hasFix = currentLocation?.latitude != null;

    // "Centre on me" before this phone has a position asks for one, then
    // centres when it arrives
    const [centreWhenFixed, setCentreWhenFixed] = useState(false);
    useEffect(() =>
    {
        if (!centreWhenFixed || !hasFix) return;
        mapRef.current?.centreOn(currentLocation);
        setCentreWhenFixed(false);
    }, [centreWhenFixed, hasFix, currentLocation]);

    function centreOnMe()
    {
        if (hasFix) return mapRef.current?.centreOn(currentLocation);
        setCentreWhenFixed(true);
        onRequestLocation?.();
    }
    const problem = fenceOn ? polygonProblem(points) : null;
    const seekers = seekerCount(draft);
    const seekerInfo = draft?.seeker_info ?? SEEKER_INFO_DEFAULT;
    // The alert distance, and the distances on offer for it: none past the found range
    const foundRange = draft?.found_range_m ?? FOUND_RANGE_DEFAULT_M;
    const alertM = alertDistance(draft);
    const alertChoices = [...new Set([...FOUND_RANGES_M, ...ALERT_DISTANCES_M, foundRange, alertM])]
        .filter((m) => m <= foundRange)
        .sort((a, b) => a - b);
    const jam = jamSettings(draft);
    const hiderBlur = draft?.hider_blur_m ?? HIDER_BLUR_DEFAULT_M;

    // Start each opening from what the lobby currently has, at the top
    const handleWillPresent = () =>
    {
        setDraft(settings);
        setHistory([]);
        setCurrent(SECTIONS[0].id);
        scrollerRef.current = null;
        heldRef.current = false;
    };

    // The element that scrolls is inside IonContent, and is asked for
    const scroller = async () => (scrollerRef.current ??= await contentRef.current?.getScrollElement() ?? null);
    // Where a part starts, down the whole scrolling page
    const topOf = (id, el) => (sectionRefs.current[id]?.getBoundingClientRect().top ?? 0) - el.getBoundingClientRect().top + el.scrollTop;

    // The part being read. The line it is read at goes from the top of the
    // sheet to its bottom as the sheet is scrolled from one end to the other,
    // so the first part is current at the top, the last at the bottom, and
    // each one in between on the way: however short the page is
    async function followScroll()
    {
        const el = await scroller();
        if (!el || heldRef.current) return;
        const room = el.scrollHeight - el.clientHeight;
        const line = el.scrollTop + (room > 0 ? el.clientHeight * (el.scrollTop / room) : 0);
        let reading = SECTIONS[0].id;
        for (const { id } of SECTIONS) if (topOf(id, el) <= line + 1) reading = id;
        setCurrent(reading);
    }

    async function goTo(id)
    {
        const el = await scroller();
        if (!el) return;
        heldRef.current = true;
        setCurrent(id);
        const gap = parseFloat(getComputedStyle(el).paddingTop) || 0;
        contentRef.current?.scrollToPoint(0, Math.max(0, topOf(id, el) - gap), getReduceMotion() ? 0 : 300);
    }
    const letGo = () => { heldRef.current = false; };

    function setPoints(next)
    {
        setHistory((h) => [...h, points]);
        setDraft((d) => ({ ...d, geofence: { points: next } }));
    }

    const undo = () =>
    {
        if (!history.length) return;
        setDraft((d) => ({ ...d, geofence: { points: history[history.length - 1] } }));
        setHistory((h) => h.slice(0, -1));
    };

    function toggleFence(on)
    {
        setHistory([]);
        // Turning it back on restores the lobby's saved area, if there was one
        setDraft((d) => ({ ...d, geofence: on ? (settings?.geofence ?? { points: [] }) : null }));
    }

    async function save()
    {
        setIsSaving(true);
        try {
            await updateSettings(draft);
            onClose();
        } catch (err) {
            setError(err.status === 'network_error'
                ? "Couldn't reach the server. Check your connection and try again."
                : err.message || "Couldn't save the settings.");
        } finally {
            setIsSaving(false);
        }
    }

    const [global, seekerSection, hiderSection] = SECTIONS;
    const sectionRef = (id) => (node) => { sectionRefs.current[id] = node; };
    // Every choice opens the same way and is locked for everyone but the host
    const select = { interface: 'action-sheet', disabled: !editable };
    const metres = (m) => `${m}\u202Fm`;

    const playAreaHelp = fenceOn
        ? `Players outside the area are flagged.${editable ? ' Tap the map to place its corners.' : ''}`
        : `Players can go anywhere.${editable ? ' Turn this on to draw an area on a map.' : ''}`;

    return (
        <IonModal isOpen={isOpen} onWillPresent={handleWillPresent} onDidDismiss={onClose} data-testid="settings-sheet">
            <IonHeader>
                <IonToolbar>
                    <IonButtons slot="start">
                        <IonButton data-testid="settings-cancel" onClick={onClose}>{editable ? 'Cancel' : 'Close'}</IonButton>
                    </IonButtons>
                    <IonTitle>Game settings</IonTitle>
                    {editable && (
                        <IonButtons slot="end">
                            <IonButton data-testid="settings-save" className="toolbar-primary" disabled={isSaving || !!problem} onClick={save}>
                                {isSaving ? 'Saving…' : 'Save'}
                            </IonButton>
                        </IonButtons>
                    )}
                </IonToolbar>
                {/* Always in reach: the three parts, the one being read marked, a tap to go to one */}
                <div className="settings-jump-bar">
                    <IonSegment
                        className={`role-segment settings-jump settings-jump--${current}`}
                        value={current}
                        swipeGesture={false}
                        aria-label="Go to"
                        data-testid="settings-jump"
                        data-current={current}
                    >
                        {SECTIONS.map(({ id, title }) => (
                            <IonSegmentButton key={id} value={id} data-testid={`settings-jump-${id}`} onClick={() => goTo(id)}>
                                <IonLabel>{title}</IonLabel>
                            </IonSegmentButton>
                        ))}
                    </IonSegment>
                </div>
            </IonHeader>

            <IonContent
                ref={contentRef}
                className="ion-padding settings-content"
                scrollEvents
                onIonScroll={followScroll}
                onTouchStart={letGo}
                onWheel={letGo}
                onKeyDown={letGo}
            >
                {!editable && (
                    <p className="settings-locked" data-testid="settings-locked">
                        {isHost ? 'Settings are fixed once the game starts' : 'Only the host can change these'}
                    </p>
                )}

                <Section
                    section={global}
                    onRef={sectionRef(global.id)}
                    after={fenceOn && (
                        <div className="play-area-editor" data-testid="play-area-editor">
                            <PlayAreaMap
                                ref={mapRef}
                                points={points}
                                onChange={setPoints}
                                editable={editable}
                                you={currentLocation}
                                maxCorners={POLYGON_LIMITS.maxCorners}
                            />
                            <p className={`play-area-status${problem && points.length ? ' play-area-status--problem' : ''}`} data-testid="play-area-status">
                                {problem
                                    ? (points.length ? problem : 'Tap the map to place the first corner')
                                    : `${points.length} corners · ${formatArea(polygonArea(points))}`}
                            </p>
                            <div className="play-area-tools">
                                {editable && (
                                    <>
                                        <IonButton size="small" className="button-secondary" data-testid="fence-undo" disabled={!history.length} onClick={undo}>Undo</IonButton>
                                        <IonButton size="small" className="button-secondary" data-testid="fence-clear" disabled={!points.length} onClick={() => setPoints([])}>Clear</IonButton>
                                    </>
                                )}
                                <IonButton size="small" className="button-secondary" data-testid="fence-me" disabled={!hasFix && !onRequestLocation} onClick={centreOnMe}>
                                    Centre on me
                                </IonButton>
                            </div>
                            {editable && (
                                <p className="settings-note">Drag a corner to move it, tap it to remove it, or tap a hollow handle to add one between two corners.</p>
                            )}
                        </div>
                    )}
                >
                    <Setting
                        helpTestId="time-limit-note"
                        help={draft?.time_limit_s
                            ? 'The hiders win if anyone is still hiding when it runs out. The clock starts when the seekers set off.'
                            : 'The game goes on until every hider is found, and then the seekers win.'}
                    >
                        <Choice
                            {...select}
                            label="Time limit"
                            data-testid="time-limit"
                            value={(draft?.time_limit_s ?? 0) / 60}
                            onIonChange={(e) => setDraft((d) => ({ ...d, time_limit_s: e.detail.value * 60 }))}
                        >
                            {TIME_LIMITS_MIN.map((m) => (
                                <IonSelectOption key={m} value={m}>{formatDuration(m * 60, 'No limit')}</IonSelectOption>
                            ))}
                        </Choice>
                    </Setting>
                    <Setting
                        helpTestId="head-start-note"
                        help={draft?.head_start_s
                            ? 'The seekers wait this long while the hiders get away.'
                            : 'The seekers set off as soon as the game starts.'}
                    >
                        <Choice
                            {...select}
                            label="Head start"
                            data-testid="head-start"
                            value={draft?.head_start_s ?? 0}
                            onIonChange={(e) => setDraft((d) => ({ ...d, head_start_s: e.detail.value }))}
                        >
                            {HEAD_STARTS_S.map((s) => (
                                <IonSelectOption key={s} value={s}>{formatDuration(s)}</IonSelectOption>
                            ))}
                        </Choice>
                    </Setting>
                    <Setting
                        helpTestId="found-range-note"
                        help="A hider can tap “I’ve been found” once a seeker is this close, and then joins the seekers."
                    >
                        <Choice
                            {...select}
                            label="Found within"
                            data-testid="found-range"
                            value={foundRange}
                            onIonChange={(e) => setDraft((d) => ({ ...d, found_range_m: e.detail.value }))}
                        >
                            {FOUND_RANGES_M.map((m) => (
                                <IonSelectOption key={m} value={m}>{metres(m)}</IonSelectOption>
                            ))}
                        </Choice>
                    </Setting>
                    {/* Last in its card: the map it opens comes straight under it */}
                    <Setting helpTestId="fence-note" help={playAreaHelp}>
                        <IonToggle
                            justify="space-between"
                            data-testid="fence-toggle"
                            checked={fenceOn}
                            disabled={!editable}
                            onIonChange={(e) => toggleFence(e.detail.checked)}
                        >
                            Limit the play area
                        </IonToggle>
                    </Setting>
                </Section>

                <Section section={seekerSection} onRef={sectionRef(seekerSection.id)}>
                    <Setting
                        helpTestId="seeker-count-note"
                        help={`${seekers === 1 ? 'One player is' : `${seekers} players are`} picked at random to seek, and everyone else hides. It takes at least ${seekers + 1} players.`}
                    >
                        <Choice
                            {...select}
                            label="Number of seekers"
                            data-testid="seeker-count"
                            value={seekers}
                            onIonChange={(e) => setDraft((d) => ({ ...d, seeker_count: e.detail.value }))}
                        >
                            {SEEKER_COUNTS.map((n) => (
                                <IonSelectOption key={n} value={n}>{String(n)}</IonSelectOption>
                            ))}
                        </Choice>
                    </Setting>
                    <Setting
                        helpTestId="hider-blur-note"
                        help={hiderBlur
                            ? 'The slower a hider moves, the less exactly seekers see where they are. Anyone going faster than an 11-minute mile is seen exactly.'
                            : 'Seekers always see exactly where each hider is.'}
                    >
                        <Choice
                            {...select}
                            label="See a still hider"
                            data-testid="hider-blur"
                            value={hiderBlur}
                            onIonChange={(e) => setDraft((d) => ({ ...d, hider_blur_m: e.detail.value }))}
                        >
                            {HIDER_BLURS_M.map((m) => (
                                <IonSelectOption key={m} value={m}>{m ? `Within ${metres(m)}` : 'Exactly'}</IonSelectOption>
                            ))}
                        </Choice>
                    </Setting>
                </Section>

                <Section section={hiderSection} onRef={sectionRef(hiderSection.id)}>
                    <Setting helpTestId="seeker-info-note" help={SEEKER_INFO_NOTES[seekerInfo]}>
                        <Choice
                            {...select}
                            label="Know about seekers"
                            data-testid="seeker-info-mode"
                            value={seekerInfo}
                            onIonChange={(e) => setDraft((d) => ({ ...d, seeker_info: e.detail.value }))}
                        >
                            {SEEKER_INFO_OPTIONS.map(({ value, label }) => (
                                <IonSelectOption key={value} value={value}>{label}</IonSelectOption>
                            ))}
                        </Choice>
                    </Setting>
                    {/* Only asked where an alert is what hiders get */}
                    {seekerInfo === 'nearby' && (
                        <Setting
                            helpTestId="seeker-alert-note"
                            help="Hiders are alerted when a seeker comes this close. It is never more than the found range."
                        >
                            <Choice
                                {...select}
                                label="Alert within"
                                data-testid="seeker-alert"
                                // Never more than the found range: a longer one is shown, and saved, as the range
                                value={alertM}
                                onIonChange={(e) => setDraft((d) => ({ ...d, seeker_alert_m: e.detail.value }))}
                            >
                                {alertChoices.map((m) => (
                                    <IonSelectOption key={m} value={m}>{metres(m)}</IonSelectOption>
                                ))}
                            </Choice>
                        </Setting>
                    )}
                    <Setting
                        helpTestId="jam-note"
                        help={jam.enabled
                            ? 'While a hider jams, they vanish from the seekers’ list and map.'
                            : 'Seekers can track every hider for the whole game.'}
                    >
                        <IonToggle
                            justify="space-between"
                            data-testid="jam-toggle"
                            checked={jam.enabled}
                            disabled={!editable}
                            onIonChange={(e) => setDraft((d) => ({ ...d, jam_enabled: e.detail.checked }))}
                        >
                            Hiders can jam
                        </IonToggle>
                    </Setting>
                    {/* The two times only matter, and only show, while jamming is on */}
                    {jam.enabled && (
                        <Setting helpTestId="jam-duration-note" help="How long a hider stays hidden each time.">
                            <Choice
                                {...select}
                                label="Jam lasts"
                                data-testid="jam-duration"
                                value={jam.duration_s}
                                onIonChange={(e) => setDraft((d) => ({ ...d, jam_duration_s: e.detail.value }))}
                            >
                                {JAM_DURATIONS_S.map((s) => (
                                    <IonSelectOption key={s} value={s}>{formatDuration(s)}</IonSelectOption>
                                ))}
                            </Choice>
                        </Setting>
                    )}
                    {jam.enabled && (
                        <Setting
                            helpTestId="jam-charge-note"
                            help="How long a jam takes to be ready: from when the seekers set off, and again after each one."
                        >
                            <Choice
                                {...select}
                                label="Charge time"
                                data-testid="jam-charge"
                                value={jam.charge_s / 60}
                                onIonChange={(e) => setDraft((d) => ({ ...d, jam_charge_s: e.detail.value * 60 }))}
                            >
                                {JAM_CHARGES_MIN.map((m) => (
                                    <IonSelectOption key={m} value={m}>{formatDuration(m * 60)}</IonSelectOption>
                                ))}
                            </Choice>
                        </Setting>
                    )}
                </Section>

                <IonToast isOpen={!!error} message={error} duration={4000} onDidDismiss={() => setError('')} />
            </IonContent>
        </IonModal>
    );
}

export default SettingsSheet;
