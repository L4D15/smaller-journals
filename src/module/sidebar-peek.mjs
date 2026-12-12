/**
 * Collapsed sidebar peek: hovering over a collapsed journal sidebar shows it expanded, overlaid on top of the pages,
 * without resizing the journal. It runs in phases so the contents don't jump around: on enter the sidebar first
 * widens with its collapsed contents pinned in place, then the expanded contents fade in; on leave they fade out
 * first, then it narrows back. The stylesheet does the layout for each phase class.
 */

const PEEK = 'smaller-journals-peek';
const OPEN = 'smaller-journals-peek-open';
const CONTENT = 'smaller-journals-peek-content';
const LEAVING = 'smaller-journals-peek-leaving';
const PEEKING = 'smaller-journals-peeking';

/** Hover time before opening, so crossing the sidebar with the mouse doesn't open it. */
const ENTER_DELAY = 80;

/** Duration of the width transition (keep in sync with the stylesheet). */
const WIDTH_DURATION = 80;

/** Duration of the contents fade out (keep in sync with the stylesheet). */
const FADE_OUT_DURATION = 60;

/** Sidebar classes for each phase. */
const PHASES = {
    closed: [],
    waiting: [],
    widening: [PEEK],
    opening: [PEEK, OPEN],
    open: [PEEK, OPEN, CONTENT],
    leaving: [PEEK, OPEN, CONTENT, LEAVING],
    narrowing: [PEEK],
};

/**
 * Peek state of each journal sheet.
 * @type {WeakMap<JournalEntrySheet, {phase: string, timer?: number}>}
 */
const states = new WeakMap();

/** Sidebar elements that already have the peek listeners. */
const boundSidebars = new WeakSet();

function getState(journal) {
    let state = states.get(journal);
    if (!state) states.set(journal, (state = { phase: 'closed' }));
    return state;
}

/** Applies a phase: its classes on the current sidebar element, and the journal's peeking class. */
function setPhase(journal, phase) {
    getState(journal).phase = phase;
    const classes = PHASES[phase];
    const sidebar = journal.parts?.sidebar;
    for (const cls of [PEEK, OPEN, CONTENT, LEAVING]) {
        sidebar?.classList.toggle(cls, classes.includes(cls));
    }
    journal.element?.classList.toggle(PEEKING, classes.includes(PEEK));
}

/** Sets a phase now and schedules the next one, replacing any pending step. */
function step(journal, phase, next, delay) {
    const state = getState(journal);
    clearTimeout(state.timer);
    state.timer = undefined;
    setPhase(journal, phase);
    if (next) state.timer = setTimeout(next, delay);
}

function startOpening(journal) {
    // Take the sidebar out of the flow at its collapsed width first, so the width transition has a start value.
    setPhase(journal, 'widening');
    void journal.parts?.sidebar?.offsetWidth;
    step(journal, 'opening', () => step(journal, 'open'), WIDTH_DURATION);
}

function startNarrowing(journal) {
    step(journal, 'narrowing', () => step(journal, 'closed'), WIDTH_DURATION);
}

function onEnter(journal, enabled) {
    if (!enabled() || journal.sidebarExpanded) return;
    switch (getState(journal).phase) {
        case 'closed':
            step(journal, 'waiting', () => startOpening(journal), ENTER_DELAY);
            break;
        case 'leaving':
            step(journal, 'open');
            break;
        case 'narrowing':
            startOpening(journal);
            break;
    }
}

function onLeave(journal) {
    switch (getState(journal).phase) {
        case 'waiting':
            step(journal, 'closed');
            break;
        case 'widening':
        case 'opening':
            startNarrowing(journal);
            break;
        case 'open':
            step(
                journal,
                'leaving',
                () => startNarrowing(journal),
                FADE_OUT_DURATION
            );
            break;
    }
}

/** Closes the peek at once. */
function resetPeek(journal) {
    if (states.has(journal)) step(journal, 'closed');
}

/** Binds the peek listeners to the journal's sidebar, and keeps the current phase when the sidebar is re-rendered. */
function bindSidebar(journal, enabled) {
    const sidebar = journal.parts?.sidebar;
    if (!sidebar) return;
    if (!boundSidebars.has(sidebar)) {
        boundSidebars.add(sidebar);
        sidebar.addEventListener('mouseenter', () => onEnter(journal, enabled));
        // While focus is inside (e.g. typing a search), stay open until it leaves too.
        sidebar.addEventListener('mouseleave', () => {
            if (!sidebar.contains(document.activeElement)) onLeave(journal);
        });
        sidebar.addEventListener('focusout', (event) => {
            if (
                !sidebar.contains(event.relatedTarget) &&
                !sidebar.matches(':hover')
            ) {
                onLeave(journal);
            }
        });
    }
    if (states.has(journal)) setPhase(journal, getState(journal).phase);
}

/**
 * Patches the journal sheet to support the peek.
 * @param {() => boolean} enabled  Whether the peek is enabled.
 */
export function patchSidebarPeek(enabled) {
    const { JournalEntrySheet } = foundry.applications.sheets.journal;
    const proto = JournalEntrySheet.prototype;

    const onRender = proto._onRender;
    proto._onRender = async function (context, options) {
        await onRender.call(this, context, options);
        bindSidebar(this, enabled);
    };

    // Pinning the sidebar open or closed ends the peek.
    const toggleSidebar = proto.toggleSidebar;
    proto.toggleSidebar = function (...args) {
        resetPeek(this);
        return toggleSidebar.apply(this, args);
    };
    JournalEntrySheet.DEFAULT_OPTIONS.actions.toggleSidebar =
        proto.toggleSidebar;

    const onClose = proto._onClose;
    proto._onClose = function (options) {
        onClose.call(this, options);
        resetPeek(this);
    };
}
