import '../styles/smaller-journals.scss';
import { buildLinkPreviewPlugin } from './link-preview.mjs';
import { patchSidebarPeek } from './sidebar-peek.mjs';

const MODULE_ID = 'smaller-journals';

/** Width of the collapsed sidebar in core's CSS (--sidebar-width-collapsed). */
const COLLAPSED_SIDEBAR_WIDTH = 40;

const setting = (key) => game.settings.get(MODULE_ID, key);

/* -------------------------------------------- */
/*  Settings                                    */
/* -------------------------------------------- */

function registerSettings() {
    const t = (key) => `SMALLER_JOURNALS.Settings.${key}`;
    const numberSetting = (key, def, min, max, onChange) =>
        game.settings.register(MODULE_ID, key, {
            name: `${t(key)}.Name`,
            hint: `${t(key)}.Hint`,
            scope: 'client',
            config: true,
            type: Number,
            range: { min, max, step: 10 },
            default: def,
            onChange,
        });

    numberSetting('entryWidth', 550, 300, 1600);
    numberSetting('sidebarWidth', 220, 120, 400, applyCssVariables);
    game.settings.register(MODULE_ID, 'startCollapsed', {
        name: `${t('startCollapsed')}.Name`,
        hint: `${t('startCollapsed')}.Hint`,
        scope: 'client',
        config: true,
        type: Boolean,
        default: false,
    });
    numberSetting('pageWidth', 550, 300, 1600);
    numberSetting('minWidth', 400, 300, 680, applyCssVariables);
    game.settings.register(MODULE_ID, 'sidebarPeek', {
        name: `${t('sidebarPeek')}.Name`,
        hint: `${t('sidebarPeek')}.Hint`,
        scope: 'client',
        config: true,
        type: Boolean,
        default: true,
        onChange: applyCssVariables,
    });
    game.settings.register(MODULE_ID, 'inlineEditing', {
        name: `${t('inlineEditing')}.Name`,
        hint: `${t('inlineEditing')}.Hint`,
        scope: 'client',
        config: true,
        type: Boolean,
        default: true,
    });
    game.settings.register(MODULE_ID, 'linkPreview', {
        name: `${t('linkPreview')}.Name`,
        hint: `${t('linkPreview')}.Hint`,
        scope: 'client',
        config: true,
        type: Boolean,
        default: true,
    });
}

/** Exposes the CSS-related settings as variables on :root, used by the module stylesheet. */
function applyCssVariables() {
    const root = document.documentElement.style;
    root.setProperty(
        '--smaller-journals-sidebar-width',
        `${setting('sidebarWidth')}px`
    );
    root.setProperty(
        '--smaller-journals-min-width',
        `${setting('minWidth')}px`
    );
    // With the peek enabled, the collapsed sidebar hides its expand button: it shows while peeking.
    document.body.classList.toggle(
        'smaller-journals-sidebar-peek',
        setting('sidebarPeek')
    );
}

/* -------------------------------------------- */
/*  Patches                                     */
/* -------------------------------------------- */

/**
 * Replaces the initial width of a sheet class, only when the caller didn't request an explicit width
 * and the concrete class (e.g. one from another module) hasn't changed core's default width.
 */
function patchInitialWidth(cls, getWidth) {
    const coreWidth = cls.DEFAULT_OPTIONS.position.width;
    const original = cls.prototype._initializeApplicationOptions;
    cls.prototype._initializeApplicationOptions = function (options) {
        const applicationOptions = original.call(this, options);
        const requested = options?.position?.width !== undefined;
        if (!requested && applicationOptions.position.width === coreWidth) {
            applicationOptions.position.width = getWidth();
        }
        return applicationOptions;
    };
}

function patchJournalSheets() {
    const { JournalEntrySheet, JournalEntryPageSheet } =
        foundry.applications.sheets.journal;
    const { RENDER_STATES } = foundry.applications.api.ApplicationV2;

    // Initial journal width: the configured one, plus the sidebar if it opens expanded.
    patchInitialWidth(JournalEntrySheet, () => {
        const width = setting('entryWidth');
        if (setting('startCollapsed')) return width;
        return width + setting('sidebarWidth') - COLLAPSED_SIDEBAR_WIDTH;
    });

    // Initial width of pages opened in their own window.
    patchInitialWidth(JournalEntryPageSheet, () => setting('pageWidth'));

    // Collapsed sidebar on first render. Only the first time the sheet opens in the session:
    // reopening it keeps the state (and width) you left it with.
    const configureRenderOptions =
        JournalEntrySheet.prototype._configureRenderOptions;
    JournalEntrySheet.prototype._configureRenderOptions = function (options) {
        if (
            this.state === RENDER_STATES.NONE &&
            !('expanded' in options) &&
            setting('startCollapsed')
        ) {
            options.expanded = false;
        }
        return configureRenderOptions.call(this, options);
    };
}

/* -------------------------------------------- */
/*  Inline page editing                         */
/* -------------------------------------------- */

/** Class added to a journal sheet while one of its pages is being edited inline. */
const EDITING_CLASS = 'smaller-journals-editing';

/** Class added to the root element of an inline page editor. */
const EDITOR_CLASS = 'smaller-journals-inline-editor';

/**
 * The page editor currently open inside each journal sheet.
 * @type {WeakMap<JournalEntrySheet, JournalEntryPageSheet>}
 */
const inlineEditors = new WeakMap();

/**
 * The open inline editors by page UUID, to route ProseMirror collaboration callbacks to them.
 * @type {Map<string, JournalEntryPageSheet>}
 */
const inlineEditorsByPage = new Map();

/** Forgets an inline editor. */
function forgetInlineEditor(journal, editor) {
    if (inlineEditors.get(journal) === editor) inlineEditors.delete(journal);
    if (inlineEditorsByPage.get(editor.document.uuid) === editor) {
        inlineEditorsByPage.delete(editor.document.uuid);
    }
    journal.element?.classList.remove(EDITING_CLASS);
}

/**
 * Opens a page in edit mode inside the journal sheet, taking the place of the page content,
 * instead of in its own window.
 */
async function openInlineEditor(journal, page, sheetClass) {
    const current = inlineEditors.get(journal);
    if (current?.document === page) return;
    if (current) await closeInlineEditor(journal);

    // In single page mode, show the edited page first, so the sidebar highlights it.
    if (!journal.isMultiple && journal.pageId !== page.id) {
        await journal.render({ pageId: page.id });
    }

    const editor = new sheetClass({
        id: '{id}-smaller-journals-edit',
        document: page,
        mode: 'edit',
        window: { frame: false, positioned: false },
    });
    inlineEditors.set(journal, editor);
    inlineEditorsByPage.set(page.uuid, editor);
    editor.addEventListener(
        'close',
        () => onInlineEditorClosed(journal, editor),
        {
            once: true,
        }
    );

    // Framed text sheets refuse to re-render while there are unsaved changes, but frameless ones
    // always re-render: keep the framed behaviour so remote updates don't discard what's being typed.
    const canRender = editor._canRender;
    editor._canRender = function (options) {
        if (this.rendered && !options.resync && this._isEditorDirty?.())
            return false;
        return canRender.call(this, options);
    };

    try {
        await editor.render({ force: true });
    } catch (err) {
        forgetInlineEditor(journal, editor);
        throw err;
    }
    if (inlineEditors.get(journal) !== editor || !editor.element) return;

    // The editor is a form nested in the journal form: its change and submit events must not
    // reach the journal, which would submit itself too.
    editor.element.classList.add(EDITOR_CLASS);
    for (const type of ['change', 'submit']) {
        editor.element.addEventListener(type, (event) =>
            event.stopPropagation()
        );
    }
    // The footer button ("Save Entry") saves and goes back to the page view. It is handled on its click
    // (also dispatched by Enter in a field) instead of on the form submit event, which the browser skips when
    // a field fails validation. Changes submitted on the fly (submitOnChange) keep the editor open.
    editor.element.addEventListener('click', (event) => {
        if (!event.target.closest('.form-footer button[type="submit"]')) return;
        event.preventDefault();
        closeInlineEditor(journal, { keepOnError: true });
    });
    // The text editor's own save (the toolbar disk button and Ctrl+S) also leaves edit mode. Its "save" event
    // fires before the editor stores its new value, so closing waits for core to finish handling it.
    editor.element.addEventListener('save', (event) => {
        if (!event.target.closest?.('prose-mirror')) return;
        setTimeout(() => closeInlineEditor(journal, { keepOnError: true }));
    });
    mountInlineEditor(journal);
}

/** Places the journal's inline editor next to the pages part, which the stylesheet hides. */
function mountInlineEditor(journal) {
    const editor = inlineEditors.get(journal);
    const pages = journal.parts?.pages;
    if (!editor?.element || !pages) return;
    if (pages.nextElementSibling !== editor.element)
        pages.after(editor.element);
    journal.element.classList.add(EDITING_CLASS);
}

/**
 * Saves the journal's inline editor and closes it, going back to the page view.
 * @param {object} [options]
 * @param {boolean} [options.keepOnError]  If saving fails, keep editing instead of closing.
 */
async function closeInlineEditor(journal, { keepOnError = false } = {}) {
    const editor = inlineEditors.get(journal);
    if (!editor) return;

    // Save explicitly, whether or not there are changes: closing must not depend on the form submit flow.
    if (editor.rendered && editor.isEditable) {
        try {
            await editor.submit();
        } catch (err) {
            ui.notifications.error(err.message, { console: false });
            console.error(err);
            if (keepOnError) return;
        }
    }

    if (inlineEditors.get(journal) !== editor) return;
    forgetInlineEditor(journal, editor);
    await editor.close({ animate: false });
}

/** Cleans up when an inline editor closes on its own (e.g. its page was deleted). */
function onInlineEditorClosed(journal, editor) {
    if (inlineEditors.get(journal) !== editor) return;
    forgetInlineEditor(journal, editor);
}

function patchInlineEditing() {
    const { JournalEntrySheet } = foundry.applications.sheets.journal;
    const proto = JournalEntrySheet.prototype;

    patchCollaborationCallbacks();

    // Edit page: open the editor inside the journal. App V1 page sheets keep their own window.
    const onEditPage = proto._onEditPage;
    proto._onEditPage = function (event, target) {
        if (!setting('inlineEditing'))
            return onEditPage.call(this, event, target);
        const { pageId } = target.closest('[data-page-id]').dataset;
        const page = this.entry.pages.get(pageId);
        const sheetClass = page?._getSheetClass();
        if (!sheetClass?.isV2) return onEditPage.call(this, event, target);
        return openInlineEditor(this, page, sheetClass);
    };
    // The editPage action holds a reference to the original method.
    JournalEntrySheet.DEFAULT_OPTIONS.actions.editPage = proto._onEditPage;

    // Add Page: create the page without opening its sheet, then edit it inside the journal.
    const createPageDialog = proto.createPageDialog;
    proto.createPageDialog = async function (...args) {
        if (!setting('inlineEditing'))
            return createPageDialog.apply(this, args);

        // createPageDialog calls createDialog synchronously: override it for this call only,
        // so it doesn't render the new page's sheet.
        const cls = foundry.documents.JournalEntryPage.implementation;
        const hadOwn = Object.hasOwn(cls, 'createDialog');
        const createDialog = cls.createDialog;
        cls.createDialog = function (data, createOptions = {}, ...rest) {
            return createDialog.call(
                this,
                data,
                { ...createOptions, renderSheet: false },
                ...rest
            );
        };
        let result;
        try {
            result = createPageDialog.apply(this, args);
        } finally {
            if (hadOwn) cls.createDialog = createDialog;
            else delete cls.createDialog;
        }

        const page = await result;
        if (!(page instanceof foundry.documents.JournalEntryPage)) return page;
        const sheetClass = page._getSheetClass();
        if (sheetClass?.isV2) await openInlineEditor(this, page, sheetClass);
        else page.sheet.render(true);
        return page;
    };
    JournalEntrySheet.DEFAULT_OPTIONS.actions.createPage =
        proto.createPageDialog;

    // Journal re-renders replace the pages part: keep the editor in place.
    const onRender = proto._onRender;
    proto._onRender = async function (context, options) {
        await onRender.call(this, context, options);
        mountInlineEditor(this);
    };

    // Going to another page closes the editor (saving it).
    const setCurrentPage = proto._setCurrentPage;
    proto._setCurrentPage = function (options) {
        setCurrentPage.call(this, options);
        const editor = inlineEditors.get(this);
        if (editor && !this.isMultiple && editor.document.id !== this.pageId) {
            closeInlineEditor(this);
        }
    };
    const goToPage = proto.goToPage;
    proto.goToPage = function (pageId, options) {
        const editor = inlineEditors.get(this);
        if (editor && editor.document.id !== pageId) closeInlineEditor(this);
        return goToPage.call(this, pageId, options);
    };

    const onClose = proto._onClose;
    proto._onClose = function (options) {
        onClose.call(this, options);
        closeInlineEditor(this);
    };
}

/**
 * Core's collaborative ProseMirror editor reports to the page's own sheet (page.sheet): new steps from the server,
 * resyncs... While the page is edited inline, that sheet isn't rendered (it has no form, and _onNewSteps throws
 * before the steps are applied, so nothing gets saved), and a resync would open it in its own window.
 * Route those callbacks to the inline editor instead.
 */
function patchCollaborationCallbacks() {
    const { JournalEntryPageProseMirrorSheet } =
        foundry.applications.sheets.journal;
    const proto = JournalEntryPageProseMirrorSheet.prototype;

    /** The inline editor that stands in for this sheet, if it isn't rendered itself. */
    const standIn = (sheet) => {
        const editor = inlineEditorsByPage.get(sheet.document?.uuid);
        return editor && editor !== sheet && !sheet.rendered ? editor : null;
    };

    const onNewSteps = proto._onNewSteps;
    proto._onNewSteps = function (...args) {
        const editor = standIn(this);
        if (editor) return editor._onNewSteps(...args);
        if (!this.form) return;
        return onNewSteps.apply(this, args);
    };

    const render = proto.render;
    proto.render = function (options, _options) {
        const renderOptions = typeof options === 'object' ? options : _options;
        const editor = renderOptions?.resync ? standIn(this) : null;
        if (editor) return editor.render({ force: true, resync: true });
        return render.call(this, options, _options);
    };
}

/* -------------------------------------------- */
/*  Content link live preview                   */
/* -------------------------------------------- */

/** Adds the content link live preview to the ProseMirror editor of text pages. */
function patchLinkPreview() {
    const { JournalEntryPageProseMirrorSheet } =
        foundry.applications.sheets.journal;
    const onConfigurePlugins =
        JournalEntryPageProseMirrorSheet.prototype._onConfigurePlugins;
    JournalEntryPageProseMirrorSheet.prototype._onConfigurePlugins = function (
        event
    ) {
        onConfigurePlugins.call(this, event);
        if (!setting('linkPreview')) return;
        try {
            event.plugins.smallerJournalsLinkPreview = buildLinkPreviewPlugin(
                this.page
            );
        } catch (err) {
            console.error(
                `${MODULE_ID} | Content link preview unavailable`,
                err
            );
        }
    };
}

/* -------------------------------------------- */

Hooks.once('init', () => {
    registerSettings();
    applyCssVariables();
    patchJournalSheets();
    patchInlineEditing();
    patchLinkPreview();
    patchSidebarPeek(() => setting('sidebarPeek'));
});
