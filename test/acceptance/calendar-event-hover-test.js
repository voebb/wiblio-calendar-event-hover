import { click, find, triggerEvent, visit } from "@ember/test-helpers";
import { test } from "qunit";
import sinon from "sinon";
import { acceptance } from "discourse/tests/helpers/qunit-helpers";

const EVENT_SELECTOR = ".fc-event[href='/t/-/18449/1']";
const HOVER_QUERY = "(hover: hover) and (pointer: fine)";

acceptance("Calendar event hover", function (needs) {
  let previewRequests;

  needs.user();
  needs.settings({
    calendar_enabled: true,
    discourse_post_event_enabled: true,
    events_calendar_categories: "1",
    calendar_categories: "",
  });

  needs.hooks.beforeEach(function () {
    this.hasHover = true;
    this.hoveredElement = undefined;
    previewRequests = 0;
    const matchMedia = window.matchMedia.bind(window);
    this.matchMediaStub = sinon
      .stub(window, "matchMedia")
      .callsFake((query) =>
        query === HOVER_QUERY ? { matches: this.hasHover } : matchMedia(query)
      );
    const testContext = this;
    this.hoverStub = sinon.stub(Element.prototype, "matches").callThrough();
    this.hoverStub.withArgs(":hover").callsFake(function () {
      return this === testContext.hoveredElement;
    });
  });

  needs.hooks.afterEach(function () {
    this.matchMediaStub.restore();
    this.hoverStub?.restore();
  });

  needs.pretender((server, helper) => {
    const event = () => ({
      id: 67501,
      name: "An event to preview",
      starts_at: moment().add(1, "day").startOf("day").toISOString(),
      ends_at: moment()
        .add(1, "day")
        .startOf("day")
        .add(1, "hour")
        .toISOString(),
      occurrences: [
        {
          starts_at: moment().add(1, "day").startOf("day").toISOString(),
          ends_at: moment()
            .add(1, "day")
            .startOf("day")
            .add(1, "hour")
            .toISOString(),
        },
      ],
      timezone: "UTC",
      creator: { id: 1, username: "admin", name: "Admin" },
      status: "public",
      should_display_invitees: false,
      post: {
        id: 67501,
        post_number: 1,
        url: "/t/event/18449/1",
        topic: { id: 18449, title: "An event to preview" },
      },
    });

    server.get("/discourse-post-event/events", () =>
      helper.response({ events: [{ ...event(), creator: null }] })
    );
    server.get("/discourse-post-event/events/:id", () => {
      previewRequests++;
      return helper.response({ event: event() });
    });
  });

  test("hover loads a preview and closes it after the pointer leaves", async function (assert) {
    await visit("/c/bug/1");
    assert.dom(EVENT_SELECTOR).exists("the event is rendered");

    this.hoveredElement = find(EVENT_SELECTOR);
    await triggerEvent(this.hoveredElement, "mouseover");

    assert.strictEqual(previewRequests, 1, "hover loads the event preview");
    assert.dom("#category-events-calendar").exists("the calendar stays open");
    assert
      .dom(".discourse-post-event")
      .exists("the preview opens after hovering");

    this.hoveredElement = undefined;
    await triggerEvent(find(EVENT_SELECTOR), "mouseout");
    assert
      .dom(".discourse-post-event")
      .doesNotExist(
        "the preview closes without a pointer over the event or menu"
      );
  });

  test("devices without a fine hover pointer keep click previews", async function (assert) {
    this.hasHover = false;
    await visit("/c/bug/1");

    await triggerEvent(find(EVENT_SELECTOR), "mouseover");
    assert.strictEqual(previewRequests, 0, "hover does not load a preview");

    await click(EVENT_SELECTOR);
    assert.strictEqual(previewRequests, 1, "click loads the event preview");
    assert
      .dom(".discourse-post-event")
      .exists("the click preview remains open");
    assert
      .dom("#category-events-calendar")
      .exists("click does not navigate away");
  });

  test("the preview stays open over More options and closes after leaving", async function (assert) {
    await visit("/c/bug/1");
    this.hoveredElement = find(EVENT_SELECTOR);
    await triggerEvent(this.hoveredElement, "mouseover");

    const preview = find("[data-identifier='post-event-menu'][data-content]");
    assert.dom(preview).exists("the event preview opens");
    this.hoveredElement = preview;
    await triggerEvent(preview, "mouseover");
    await click(".discourse-post-event .more-dropdown");

    const moreMenu = find(
      "[data-identifier='discourse-post-event-more-menu'][data-content]"
    );
    assert.dom(moreMenu).exists("More options opens");

    this.hoveredElement = moreMenu;
    await triggerEvent(preview, "mouseleave", { relatedTarget: moreMenu });
    await triggerEvent(preview, "mouseout", { relatedTarget: moreMenu });
    await triggerEvent(moreMenu, "mouseover", { relatedTarget: preview });
    assert
      .dom(".discourse-post-event")
      .exists("the preview stays open over its portalled submenu");

    this.hoveredElement = preview;
    await triggerEvent(moreMenu, "mouseout", { relatedTarget: preview });
    await triggerEvent(preview, "mouseover", { relatedTarget: moreMenu });
    assert
      .dom(".discourse-post-event")
      .exists("the pointer can return to the preview");

    this.hoveredElement = undefined;
    await triggerEvent(preview, "mouseout");
    assert
      .dom(".discourse-post-event")
      .doesNotExist("the preview closes after leaving the menu family");
  });
});
