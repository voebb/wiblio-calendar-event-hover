# Wiblio Calendar Event Hover

This Discourse theme component opens the calendar’s event popover after the
pointer rests on an event for 120 ms. Passing over events more quickly skips
their detail requests. It requires the bundled `discourse-events` plugin
(called `discourse-calendar` in older Discourse releases).
It works with Foundation and the Wiblio theme, with or without the Wiblio Community plugin.
If the calendar component is absent, the initializer does nothing.

The preview stays open while the pointer or keyboard focus is on the event,
the preview or a nested menu such as More options. It closes 150 ms after both
leave. Clicking the event keeps the same preview open without loading it again.
Press Escape or click outside to dismiss it.
Hover previews touch the event anchor (`offset: 0`) below it, or above it if there
is more space. They cannot shift across their anchor to fit the viewport. When
the preview is taller than the available space, its content scrolls instead.
A click before the preview appears opens the event immediately. Touch and
keyboard navigation use the calendar’s usual controls. Entries without post
events keep their original tooltip and navigation behavior.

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
the menu's placement options. Wiblio’s calendar badge colors and toolbar layout
remain in the parent theme. The component listens on the event and its menus.
It checks nested menus separately because Discourse renders them outside the
main popover.

The extension depends on the plugin's `setupCalendar`, `activeMenu`, and popover
options. Verify hover, crossing into the popover, moving rapidly between events,
click, touch, keyboard opening, and navigating away after calendar plugin updates.

Install development dependencies with `pnpm install`, then run `pnpm lint`.
Run `pnpm test` to check opening delays, click handling and cleanup without
starting Discourse.
After importing the component into a local Discourse instance with the calendar
plugin enabled, run its browser tests from the Discourse root:

```sh
bin/qunit --target discourse-events --qunit-path /theme-qunit --theme-name 'Wiblio Calendar Event Hover'
```
