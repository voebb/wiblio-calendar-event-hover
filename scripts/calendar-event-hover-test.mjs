import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const initializerPath = new URL(
  "../javascripts/discourse/api-initializers/calendar-event-hover.js",
  import.meta.url
);
// Stub the Discourse imports and Ember decorator to run the initializer in Node.
const initializer = (await readFile(initializerPath, "utf8"))
  .replace(/^import .*;\n/gm, "")
  .replace(/^\s*@action\n/m, "\n")
  .replace("export default ", "");

class Element {}

function deferred() {
  let resolve;
  const promise = new Promise((callback) => (resolve = callback));
  return { promise, resolve };
}

async function setupCalendar() {
  const timers = new Set();
  const addedListeners = [];
  const optionHandlers = new Map([
    [
      "eventClick",
      ({ event }) => {
        calendar.activeMenu = event.extendedProps.postEvent.menu;
      },
    ],
  ]);
  const menus = new Set();
  let destroy;
  let calendar;
  const document = new EventTarget();
  const addEventListener = document.addEventListener.bind(document);
  document.addEventListener = (name, listener) => {
    addedListeners.push(name);
    addEventListener(name, listener);
  };

  runInNewContext(initializer, {
    apiInitializer(initialize) {
      initialize({
        modifyClass(_name, extend) {
          const Calendar = extend(
            class {
              setupCalendar() {
                this.calendar = {
                  getOption: (name) => optionHandlers.get(name),
                  setOption: (name, handler) =>
                    optionHandlers.set(name, handler),
                };
                this.menu = { registeredMenus: menus };
              }
            }
          );
          calendar = new Calendar();
        },
      });
    },
    cancel: (callback) => timers.delete(callback),
    discourseLater(callback) {
      timers.add(callback);
      return callback;
    },
    document,
    Element,
    registerDestructor(_calendar, callback) {
      destroy = () => {
        calendar.isDestroying = true;
        callback();
      };
    },
    updatePosition: (trigger) => trigger.position.promise,
    window: { matchMedia: () => ({ matches: true }) },
  });
  await calendar.setupCalendar();

  return {
    activeMenu: () => calendar.activeMenu,
    addedListeners,
    destroy,
    menus,
    open: optionHandlers.get("eventMouseEnter"),
    click: optionHandlers.get("eventClick"),
    leave: () => document.dispatchEvent(new Event("mouseout")),
    setFocus(element) {
      document.activeElement = element;
    },
    leaveFocus(element) {
      document.activeElement = undefined;
      const event = new Event("focusout");
      Object.defineProperty(event, "target", { value: element });
      document.dispatchEvent(event);
    },
    runTimers() {
      for (const callback of [...timers]) {
        timers.delete(callback);
        callback();
      }
    },
  };
}

function eventInfo(id) {
  const position = deferred();
  const postEvent = { id };
  const el = { position, matches: () => true, contains: () => false };
  const menu = {
    expanded: true,
    content: { matches: () => false },
    trigger: el,
    options: { data: { event: postEvent } },
    close() {
      this.expanded = false;
      this.options.onClose?.();
    },
  };
  postEvent.menu = menu;
  return {
    position,
    menu,
    info: { el, event: { extendedProps: { postEvent } } },
  };
}

for (const count of [2, 3]) {
  test(`rapid switching across ${count} events keeps the latest menu's cleanup`, async () => {
    const calendar = await setupCalendar();
    const events = Array.from({ length: count }, (_, index) =>
      eventInfo(index + 1)
    );
    const opening = [];

    for (const event of events) {
      opening.push(calendar.open(event.info));
      // Let each open reach the positioning promise before starting the next.
      await Promise.resolve();
    }

    const current = events.at(-1);
    current.position.resolve();
    await opening.at(-1);

    for (const event of events.slice(0, -1)) {
      event.position.resolve();
    }
    await Promise.all(opening);

    assert.deepEqual(
      calendar.addedListeners.filter((name) => name.startsWith("mouse")),
      ["mouseover", "mouseout"]
    );
    current.info.el.matches = () => false;
    calendar.destroy();
    calendar.runTimers();
    calendar.leave();
    calendar.runTimers();
    assert.equal(current.menu.expanded, true);
  });
}

test("a menu closed while positioning adds no listeners", async () => {
  const calendar = await setupCalendar();
  const { info, menu, position } = eventInfo(1);
  const opened = calendar.open(info);
  await Promise.resolve();
  menu.close();
  position.resolve();
  await opened;
  assert.deepEqual(calendar.addedListeners, []);
});

test("tearing down the calendar cancels a hover still positioning", async () => {
  const calendar = await setupCalendar();
  const { info, position } = eventInfo(1);
  const opened = calendar.open(info);
  await Promise.resolve();
  calendar.destroy();
  position.resolve();
  await opened;
  assert.deepEqual(calendar.addedListeners, []);
});

test("click delegates opening without mouse-leave dismissal", async () => {
  const calendar = await setupCalendar();
  const hover = eventInfo(1);
  const click = eventInfo(2);
  const positioning = calendar.open(hover.info);
  await Promise.resolve();
  await calendar.click(click.info);
  hover.position.resolve();
  await positioning;
  assert.equal(click.menu.expanded, true);
  assert.deepEqual(calendar.addedListeners, []);
});

for (const triggerProperty of ["triggerElement", "trigger"]) {
  test(`the pointer can cross into a portalled submenu using ${triggerProperty}`, async () => {
    const calendar = await setupCalendar();
    const { info, menu, position } = eventInfo(1);
    const opened = calendar.open(info);
    position.resolve();
    await opened;

    const submenuTrigger = new Element();
    menu.content.contains = (node) => node === submenuTrigger;
    const submenu = {
      expanded: true,
      [triggerProperty]: submenuTrigger,
      content: { matches: () => true, contains: () => false },
    };
    calendar.menus.add(submenu);

    info.el.matches = () => false;
    calendar.leave();
    calendar.runTimers();
    assert.equal(menu.expanded, true);

    submenu.content.matches = () => false;
    calendar.leave();
    calendar.runTimers();
    assert.equal(menu.expanded, false);
  });
}

test("leaving with the pointer keeps a preview open while its submenu owns focus", async () => {
  const calendar = await setupCalendar();
  const { info, menu, position } = eventInfo(1);
  const opened = calendar.open(info);
  position.resolve();
  await opened;

  const submenuTrigger = new Element();
  const submenuAction = new Element();
  menu.content.contains = (node) => node === submenuTrigger;
  calendar.menus.add({
    expanded: true,
    triggerElement: submenuTrigger,
    content: {
      contains: (node) => node === submenuAction,
      matches: () => false,
    },
  });
  calendar.setFocus(submenuAction);
  info.el.matches = () => false;
  calendar.leave();
  calendar.runTimers();
  assert.equal(
    menu.expanded,
    true,
    "focus in a portalled submenu delays closing"
  );

  calendar.leaveFocus(submenuAction);
  calendar.runTimers();
  assert.equal(menu.expanded, false, "closing resumes after focus leaves");
});

test("hovering another event does not replace a preview with a focused action", async () => {
  const calendar = await setupCalendar();
  const focused = eventInfo(1);
  const other = eventInfo(2);
  focused.position.resolve();
  other.position.resolve();
  await calendar.open(focused.info);
  const action = new Element();
  focused.menu.content.contains = (node) => node === action;
  calendar.setFocus(action);

  await calendar.open(other.info);
  assert.equal(calendar.activeMenu(), focused.menu);
  await calendar.click(other.info);
  assert.equal(calendar.activeMenu(), other.menu);
});
