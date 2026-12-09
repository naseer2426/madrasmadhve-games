# Frontend conventions

Follow the current phase in [project status](project-status.md). During Phase 1,
keep pages consistent with the login color scheme and focus on functionality.

Use React Router for application navigation and shadcn/ui with Tailwind for new
application controls. Reuse components from `src/components/ui` before adding
custom controls. Keep shared control styles and semantic tokens in one place;
page styles should arrange content rather than redefine buttons and inputs.
Use Card for boxed content, Alert for feedback panels, Dialog for access editing,
and AlertDialog for confirmations. Use Tabs for the sign-in/register switch;
navigation between URLs remains React Router links. Keep native select and
datalist behavior where it supports the phone flow.
Preserve the approved participant login design. All screens use Tailwind utilities
and the shared controls. `src/style.css` contains the Tailwind import, theme tokens,
and base defaults. Keep page layouts in React components rather than adding page
stylesheets or global control overrides. `components.json` points to this shared
stylesheet for shadcn additions.

Use `AdminLayout` and `AdminNav` for the shared admin header and navigation.
`ParticipantLayout` preserves the participant branding and responsive layout.
Add routes with React Router links so
navigation preserves the document and browser back/forward work. Do not clear
loaded content merely because a background request has started.

Account data belongs above routes. Directory data belongs to Users. Unsaved
role and group edits belong to the editor for the selected account. Preserve
loaded data and drafts during refreshes for the same authorized user. Clear
protected content on confirmed sign-out, identity changes, or loss of access.
A transient request failure should retain existing data and offer retry.

Before accepting a UI change, open populated states locally and perform the main
action. For Users, find a person with a long name/email and several groups, edit
their access, and reach Save at narrow phone and laptop widths. Exercise empty,
loading, error, protected-admin, and stale-edit states. Inspect the rendered
screen, fix concrete layout or interaction problems, and reopen that same state.
The browser fixtures in `tests/browser/fixtures.ts` make these states repeatable.
Run them with `npm run test:ui`. Keep this thorough verification local. On the
deployed test app, run only a quick happy-path check of the changed flow and
capture the phone and laptop screenshots required for PR review.

These practices follow the component reuse, preview fixtures, and state ownership
in [gtn2](https://github.com/naseer-home-server/gtn2/tree/484b8a1968ad745c23b312cd0b27e86cf65755ac/game/frontend).
Custom visual redesign needs the user's theme or reference and a defined scope.
A functioning first render is the start of visual review, not its completion.
