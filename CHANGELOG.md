# Unreleased

-   Collapsed sidebar peek: hovering over a collapsed page sidebar shows it expanded on top of the pages, without resizing the journal. Client setting to turn it off. With it enabled, the collapsed sidebar hides its expand and previous / next buttons, which show while peeking.
-   Fix: inline page editing failed to save text pages, because ProseMirror's collaboration callbacks went to the page's own (closed) sheet. "Save Entry" now always saves and leaves edit mode, even without changes.
-   The text editor's own save (toolbar disk button and Ctrl+S) also leaves inline edit mode.

# 1.1.0

-   Inline page editing: editing a page opens the editor inside the journal, in place of the page, instead of in a separate window. Enabled by default, with a client setting to turn it off. Pages whose sheet is still App V1 keep opening in their own window.
-   New pages created with "Add Page" open straight in the inline editor.
-   Live preview of content links in the page editor: links show as normal links and expand to their raw text while the cursor is in them. Click to edit, Ctrl/Cmd + click to open. Client setting to turn it off.

# 1.0.0

-   Initial release: configurable initial width for journals and standalone pages, resizable down to a configurable minimum width, configurable sidebar width and an option to open journals with the sidebar collapsed.
-   The sidebar footer keeps the "Add Page" label on a single line with narrower sidebars.
-   Ownership Viewer compatibility: its markers are hidden when the sidebar is collapsed, so only the page number shows.
