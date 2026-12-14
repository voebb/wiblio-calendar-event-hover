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

function dismissOnMouseLeave(element, menu, menuService) {
  const content = menu.content;
  const hoverTargets = () => menuTargets(content, menuService, element);
  let closeTimer;

  const cancelClose = () => {
    cancel(closeTimer);
    closeTimer = undefined;
  };
  const scheduleClose = () => {
    if (closeTimer) {
      return;
    }

    closeTimer = discourseLater(() => {
      closeTimer = undefined;
      const targets = hoverTargets();
      if (
        menu.expanded &&
        !hasFocus(targets) &&
        !targets.some((target) => target.matches(":hover"))
      ) {
        menu.close({ focusTrigger: false });
      }
    }, 150);
  };

  const onMouseOver = (event) => {
    if (hoverTargets().some((target) => target.contains(event.target))) {
      cancelClose();
    } else {
      scheduleClose();
    }
  };

  const onFocusOut = (event) => {
    if (hoverTargets().some((target) => target.contains(event.target))) {
      scheduleClose();
    }
  };

  document.addEventListener("focusout", onFocusOut);
  document.addEventListener("mouseover", onMouseOver);
  document.addEventListener("mouseout", scheduleClose);

  const onClose = menu.options.onClose;
  const closePreview = (...args) => {
    cleanup();
    return onClose?.apply(menu.options, args);
  };
  const cleanup = () => {
    cancelClose();
    document.removeEventListener("focusout", onFocusOut);
    document.removeEventListener("mouseover", onMouseOver);
    document.removeEventListener("mouseout", scheduleClose);
    if (menu.options.onClose === closePreview) {
      menu.options.onClose = onClose;
    }
  };

  menu.options.onClose = closePreview;

  // The pointer may have left while the menu was rendering.
  scheduleClose();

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
          let cleanup;
          let hoverRequest = 0;
          let openingPreview;

          const clearPreview = () => {
            hoverRequest++;
            cleanup?.();
            cleanup = undefined;
          };
          registerDestructor(this, clearPreview);

          const openPreview = async (info) => {
            clearPreview();
            const request = hoverRequest;
            const isCurrentRequest = () =>
              request === hoverRequest &&
              !this.isDestroying &&
              !this.isDestroyed;

            // Let the calendar finish opening its menu before starting another.
            const previousOpen = openingPreview;
            if (previousOpen) {
              await previousOpen.catch(() => {});
            }
            if (!isCurrentRequest()) {
              return;
            }

            const open = onClick(info);
            openingPreview = open;
            try {
              await open;
            } finally {
              if (openingPreview === open) {
                openingPreview = undefined;
              }
            }

            const menu = this.activeMenu;
            const content = menu?.content;
            const isCurrent = () =>
              isCurrentRequest() &&
              this.activeMenu === menu &&
              menu?.expanded &&
              content &&
              menu.content === content;

            if (
              !isCurrent() ||
              menu.options.data.event !== info.event.extendedProps.postEvent
            ) {
              return;
            }

            Object.assign(menu.options, {
              placement: "bottom-start",
              fallbackPlacements: ["top-start"],
              offset: 0,
              // Shifting toward the viewport must not cross the event anchor.
              crossAxisShift: false,
              constrainHeightToViewport: true,
            });
            await updatePosition(menu.trigger, content, menu.options);

            if (isCurrent()) {
              cleanup = dismissOnMouseLeave(info.el, menu, this.menu);
            }
          };

          this.calendar.setOption("eventClick", (info) => {
            clearPreview();
            return onClick(info);
          });

          this.calendar.setOption("eventMouseEnter", (info) => {
            const { postEvent } = info.event.extendedProps;

            if (
              !postEvent?.id ||
              !window.matchMedia("(hover: hover) and (pointer: fine)").matches
            ) {
              return onMouseEnter?.(info);
            }

            const menu = this.activeMenu;
            if (
              menu?.expanded &&
              (menu.options.data.event === postEvent ||
                (menu.content &&
                  hasFocus(menuTargets(menu.content, this.menu))))
            ) {
              return;
            }

            return openPreview(info);
          });
        }
      },
    { ignoreMissing: true }
  );
});
