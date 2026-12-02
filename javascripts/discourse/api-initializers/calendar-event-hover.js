import { registerDestructor } from "@ember/destroyable";
import { action } from "@ember/object";
import { cancel } from "@ember/runloop";
import { updatePosition } from "discourse/float-kit/lib/update-position";
import { apiInitializer } from "discourse/lib/api";
import discourseLater from "discourse/lib/later";

function dismissOnMouseLeave(element, menu, menuService) {
  const content = menu.content;
  let closeTimer;

  const hoverTargets = () => {
    const targets = new Set([element, content]);

    // Submenus are portalled outside their parent's content.
    for (const target of targets) {
      for (const child of menuService.registeredMenus) {
        if (
          child.expanded &&
          child.triggerElement &&
          child.content &&
          target.contains(child.triggerElement)
        ) {
          targets.add(child.content);
        }
      }
    }

    return [...targets];
  };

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
      if (!hoverTargets().some((target) => target.matches(":hover"))) {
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

  document.addEventListener("mouseover", onMouseOver);
  document.addEventListener("mouseout", scheduleClose);

  const cleanup = () => {
    cancelClose();
    document.removeEventListener("mouseover", onMouseOver);
    document.removeEventListener("mouseout", scheduleClose);
  };

  const onClose = menu.options.onClose;
  menu.options.onClose = () => {
    cleanup();
    return onClose?.();
  };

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
          let cleanup = () => {};

          registerDestructor(this, () => cleanup());

          const openEvent = async (info, fromHover = false) => {
            const mouseOpened = fromHover || info.el.matches(":hover");
            cleanup();
            await onClick(info);

            const menu = this.activeMenu;
            if (
              !this.isDestroying &&
              !this.isDestroyed &&
              menu?.expanded &&
              menu.content &&
              menu.options.data.event === info.event.extendedProps.postEvent &&
              window.matchMedia("(hover: hover) and (pointer: fine)").matches &&
              mouseOpened
            ) {
              if (fromHover) {
                Object.assign(menu.options, {
                  placement: "bottom-start",
                  fallbackPlacements: ["top-start"],
                  offset: 0,
                  // Shifting toward the viewport must not cross the event anchor.
                  crossAxisShift: false,
                  constrainHeightToViewport: true,
                });
                await updatePosition(menu.trigger, menu.content, menu.options);
              }

              cleanup = dismissOnMouseLeave(info.el, menu, this.menu);
            }
          };

          this.calendar.setOption("eventClick", (info) => openEvent(info));

          this.calendar.setOption("eventMouseEnter", (info) => {
            const { postEvent } = info.event.extendedProps;

            if (
              !postEvent?.id ||
              !window.matchMedia("(hover: hover) and (pointer: fine)").matches
            ) {
              return onMouseEnter?.(info);
            }

            if (
              this.activeMenu?.expanded &&
              this.activeMenu.options.data.event === postEvent
            ) {
              return;
            }

            return openEvent(info, true);
          });
        }
      },
    { ignoreMissing: true }
  );
});
