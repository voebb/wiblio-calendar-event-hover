# Wiblio Calendar Event Hover

A Discourse theme component that opens the existing event popover when a mouse
enters a calendar event. Requires post events from Discourse’s bundled `discourse-events` plugin
(called `discourse-calendar` in older Discourse releases).
It works with Foundation and the Wiblio theme, with or without the Wiblio Community plugin.
If the calendar component is absent, the initializer does nothing.

The popover stays open while the pointer is over the event, the popover, or one
of its nested menus, including More options. It closes 150 ms after leaving all
of them, allowing the pointer to cross the gap into the popover controls.
Hover previews touch the event anchor (`offset: 0`) below it, or above it if there
is more space. They cannot shift across their anchor to fit the viewport. When
the preview is taller than the available space, its content scrolls instead.
Click, touch, and keyboard opening retain the calendar
plugin's existing behavior. Entries without post events keep their original
tooltip and navigation behavior.

## Installation

Install from the [Git repository](https://github.com/voebb/wiblio-calendar-event-hover)
or upload the component archive through **Admin > Appearance > Themes & components**.
Attach it to each theme that should use hover previews. For local development,
run `discourse_theme watch .` in this directory and select the component to sync.
No server restart is required.

When upgrading Wiblio from the inline implementation, check that the component
is included. Remove the old `calendar-event-hover.js` initializer from the parent
theme to avoid applying the extension twice.

## Development

The initializer extends the calendar plugin's `full-calendar` component and reuses
its event click handler to render the standard popover. Hover positioning uses
the menu's placement options. It adds no CSS or colors;
Wiblio's calendar badge colors and toolbar layout remain in the parent theme.
Pointer listeners and the close timer are cleaned up when the popover closes or
the calendar is destroyed.

The extension depends on the plugin's `setupCalendar`, `activeMenu`, and popover
options. Verify hover, crossing into the popover, moving rapidly between events,
click, touch, keyboard opening, and navigating away after calendar plugin updates.

Install development dependencies with `pnpm install`, then run `pnpm lint`.
Run `pnpm test` to exercise the
positioning races and cleanup without starting Discourse.
After importing the component into a local Discourse instance with the calendar
plugin enabled, run its browser tests from the Discourse root:

```sh
bin/qunit --qunit-path /theme-qunit --theme-name wiblio-calendar-event-hover
```
