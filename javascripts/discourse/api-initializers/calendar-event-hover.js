import { registerDestructor } from "@ember/destroyable";
import { action } from "@ember/object";
import { cancel } from "@ember/runloop";
import { updatePosition } from "discourse/float-kit/lib/update-position";
import { apiInitializer } from "discourse/lib/api";
import discourseLater from "discourse/lib/later";

function menuTargets(content, menuService, anchor) {
  const targets = new Set([content]);
  if (anchor) {
    targets.add(anchor);
  }

  // Submenus are portalled outside their parent's content.
  for (const target of targets) {
    for (const child of menuService.registeredMenus) {
      // Older versions expose the DOM element directly on the trigger.
      const trigger = child.triggerElement ?? child.trigger;
      if (
        child.expanded &&
        trigger instanceof Element &&
        child.content &&
        target.contains(trigger)
      ) {
        targets.add(child.content);
      }
    }
  }

  return [...targets];
}

function hasFocus(targets) {
  const focused = document.activeElement;
  return focused && targets.some((target) => target.contains(focused));
}

function watchPreview(element, menu, menuService) {
  const controller = new AbortController();
  const { signal } = controller;
  let timer;

  function watch(target) {
    target.addEventListener("mouseout", scheduleCheck, { signal });
    target.addEventListener("focusout", scheduleCheck, { signal });
  }

  function scheduleCheck(event) {
    if (event?.currentTarget.contains(event.relatedTarget)) {
      return;
    }
    cancel(timer);
    timer = discourseLater(() => {
      if (!menu.expanded) {
        return;
      }

      const targets = menuTargets(menu.content, menuService, element);
      if (
        hasFocus(targets) ||
        targets.some((target) => target.matches(":hover"))
      ) {
        // A submenu can appear after the preview has opened.
        for (const target of targets) {
          if (target !== element && target !== menu.content) {
            watch(target);
          }
        }
      } else {
        menu.close({ focusTrigger: false });
      }
    }, 150);
  }

  watch(element);
  watch(menu.content);
  // The calendar uses a virtual trigger, so FloatKit sees this as an outside click.
  element.addEventListener("pointerdown", (event) => event.stopPropagation(), {
    signal,
  });
  const onClose = menu.options.onClose;
  function cleanup() {
    cancel(timer);
    controller.abort();
    menu.options.onClose = onClose;
  }
  menu.options.onClose = (...args) => {
    cleanup();
    return onClose?.apply(menu.options, args);
  };

  // The pointer may have left during rendering.
  scheduleCheck();
  return cleanup;
}

export default apiInitializer((api) => {
  api.modifyClass(
    "component:full-calendar",
    (Superclass) =>
      class extends Superclass {
        @action
        async setupCalendar() {
          await super.setupCalendar(...arguments);

          if (this.isDestroying || this.isDestroyed || !this.calendar) {
            return;
          }

          const onMouseEnter = this.calendar.getOption("eventMouseEnter");
          const onClick = this.calendar.getOption("eventClick");
          let openTimer;
          let preview;

          function clearPreview() {
            cancel(openTimer);
            preview?.cleanup?.();
            preview = undefined;
          }
          registerDestructor(this, clearPreview);

          const openPreview = async (info) => {
            const postEvent = info.event.extendedProps.postEvent;
            const active = this.activeMenu;
            if (
              !info.el.matches(":hover") ||
              (active?.expanded &&
                (active.options.data.event === postEvent ||
                  (active.content &&
                    hasFocus(menuTargets(active.content, this.menu)))))
            ) {
              return;
            }

            clearPreview();
            const request = { element: info.el, opening: true };
            preview = request;
            try {
              await onClick(info);
            } finally {
              request.opening = false;
            }

            const menu = this.activeMenu;
            if (
              preview !== request ||
              !menu?.expanded ||
              !menu.content ||
              menu.options.data.event !== postEvent
            ) {
              return;
            }

            request.menu = menu;
            Object.assign(menu.options, {
              placement: "bottom-start",
              fallbackPlacements: ["top-start"],
              offset: 0,
              crossAxisShift: false,
              constrainHeightToViewport: true,
            });
            request.cleanup = watchPreview(info.el, menu, this.menu);
            await updatePosition(menu.trigger, menu.content, menu.options);
          };

          this.calendar.setOption("eventClick", (info) => {
            const pin =
              preview?.element === info.el &&
              (preview.opening ||
                (preview.menu === this.activeMenu && preview.menu?.expanded));
            clearPreview();
            if (pin) {
              info.jsEvent.preventDefault();
              return;
            }
            return onClick(info);
          });

          this.calendar.setOption("eventMouseEnter", (info) => {
            cancel(openTimer);
            if (
              !info.event.extendedProps.postEvent?.id ||
              !window.matchMedia("(hover: hover) and (pointer: fine)").matches
            ) {
              return onMouseEnter?.(info);
            }
            openTimer = discourseLater(() => openPreview(info), 120);
          });
        }
      },
    { ignoreMissing: true }
  );
});
