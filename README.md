# Smaller Journals

Opens journals in FoundryVTT with a smaller width, without stopping you from resizing them afterwards.

## Features

-   Configurable initial width for journals and for journal pages opened in their own window.
-   Journals can still be resized freely, down to a configurable minimum width (Foundry forces 680px).
-   Optionally open journals with the page sidebar collapsed.
-   Configurable sidebar width.
-   Hovering over a collapsed sidebar shows it expanded on top of the pages, without resizing the journal (can be turned off).
-   Edit pages inside the journal window, in place of the page, instead of in a separate window (can be turned off). "Save Entry" saves and goes back to the page; changing page or closing the journal also saves.

All settings are per client, so each player can pick their own.

Only the initial width of the core journal sheets changes: sheets from other modules that set their own width keep it.

## Development

-   `npm install`
-   `npm run dev`: builds in watch mode straight into the Foundry data folder set in `foundryconfig.json` (`data_folder`).
-   `npm run build`: production build in `dist/smaller-journals` plus `dist/smaller-journals.zip`.

Pushing a tag on `master` publishes a GitHub release with the zip and the manifest.
