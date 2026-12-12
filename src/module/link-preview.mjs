/**
 * Obsidian-like live preview of content links (@UUID[...]{...}) in the ProseMirror editor of journal pages:
 * links are shown with their normal style, and expand to their raw text while the cursor is inside them.
 */

/** Class of the widget that shows a link in place of its raw text. */
const WIDGET_CLASS = 'smaller-journals-link';

/** Class of the raw text of a link while it is replaced by its widget. */
const SOURCE_CLASS = 'smaller-journals-link-source';

let decorationClasses;

/**
 * Foundry doesn't expose prosemirror-view's Decoration and DecorationSet, which must come from the same copy
 * as its EditorView. The tables library it ships creates them for cell selections: take the classes from there.
 * @returns {{Decoration: Function, DecorationSet: Function}}
 */
function getDecorationClasses() {
    if (decorationClasses) return decorationClasses;
    const { tables, dom, EditorState } = ProseMirror;
    const doc = dom.parseString(
        '<table><tbody><tr><td><p>x</p></td></tr></tbody></table>'
    );
    let cellPos;
    doc.descendants((node, pos) => {
        if (cellPos === undefined && node.type.spec.tableRole === 'cell') {
            cellPos = pos;
        }
        return cellPos === undefined;
    });
    const selection = tables.CellSelection.create(doc, cellPos);
    const state = EditorState.create({ doc, selection });
    const set = tables.tableEditing().props.decorations(state);
    decorationClasses = {
        Decoration: set.find()[0].constructor,
        DecorationSet: set.constructor,
    };
    return decorationClasses;
}

/** The same pattern core's TextEditor uses to enrich content links. */
function getLinkPattern() {
    const types = CONST.DOCUMENT_LINK_TYPES.concat(['Compendium', 'UUID']);
    return new RegExp(
        `@(${types.join('|')})\\[([^#\\]]+)(?:#([^\\]]+))?](?:{([^}]+)})?`,
        'g'
    );
}

/**
 * Finds the content links of a document.
 * @returns {{from: number, to: number, match: RegExpMatchArray}[]}
 */
function findLinks(doc, pattern) {
    const links = [];
    doc.descendants((node, pos) => {
        if (!node.isTextblock) return true;
        // Leaf inline nodes (images, line breaks) take one position: count them as one character.
        const text = node.textBetween(0, node.content.size, undefined, '￼');
        for (const match of text.matchAll(pattern)) {
            const from = pos + 1 + match.index;
            links.push({ from, to: from + match[0].length, match });
        }
        return false;
    });
    return links;
}

/** Whether the selection touches a link, including the positions right before and after it. */
function isRevealed(link, selection) {
    return selection.from <= link.to && selection.to >= link.from;
}

/** Builds the widget shown in place of a link: the same anchor core renders in view mode. */
function createWidget(view, link, relativeTo) {
    const { TextSelection } = ProseMirror;
    const span = document.createElement('span');
    span.className = WIDGET_CLASS;
    span.contentEditable = 'false';
    span.textContent = link.match[4] ?? link.match[2];

    foundry.applications.ux.TextEditor.implementation
        ._createContentLink(link.match, { relativeTo })
        .then((anchor) => {
            anchor.draggable = false;
            span.replaceChildren(anchor);
        })
        .catch((err) => console.error(err));

    span.addEventListener('mousedown', (event) => event.preventDefault());
    span.addEventListener('click', (event) => {
        // Ctrl/Cmd + click: let core open the linked document.
        if (event.ctrlKey || event.metaKey) return;
        event.preventDefault();
        event.stopPropagation();

        // Click: expand the link, with the cursor at the end of its label (or of the whole link).
        const pos = view.posAtDOM(span, 0);
        if (pos == null) return;
        const length = link.to - link.from;
        const caret = pos + (link.match[4] ? length - 1 : length);
        const { doc } = view.state;
        view.dispatch(
            view.state.tr.setSelection(
                TextSelection.create(doc, Math.min(caret, doc.content.size))
            )
        );
        view.focus();
    });
    return span;
}

/**
 * Builds the live preview plugin.
 * @param {ClientDocument} [relativeTo]  Document to resolve relative UUIDs against.
 * @returns {ProseMirror.Plugin}
 */
export function buildLinkPreviewPlugin(relativeTo) {
    const { Plugin, PluginKey } = ProseMirror;
    const { Decoration, DecorationSet } = getDecorationClasses();
    const pattern = getLinkPattern();
    const key = new PluginKey('smallerJournalsLinkPreview');

    return new Plugin({
        key,
        state: {
            init: (_config, state) => findLinks(state.doc, pattern),
            apply: (tr, links) =>
                tr.docChanged ? findLinks(tr.doc, pattern) : links,
        },
        props: {
            decorations(state) {
                const decorations = [];
                for (const link of key.getState(state)) {
                    if (isRevealed(link, state.selection)) continue;
                    const { from, to, match } = link;
                    decorations.push(
                        Decoration.widget(
                            from,
                            (view) => createWidget(view, link, relativeTo),
                            {
                                key: `${match[0]}`,
                                side: -1,
                                ignoreSelection: true,
                                stopEvent: () => true,
                            }
                        ),
                        Decoration.inline(from, to, { class: SOURCE_CLASS })
                    );
                }
                return DecorationSet.create(state.doc, decorations);
            },
        },
    });
}
