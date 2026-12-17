import {
  click,
  find,
  focus,
  settled,
  triggerEvent,
  visit,
} from "@ember/test-helpers";
import { test } from "qunit";
import sinon from "sinon";
import { acceptance } from "discourse/tests/helpers/qunit-helpers";

const EVENT_IDS = [18449, 18450, 18451];
const eventSelector = (topicId) => `.fc-event[href='/t/-/${topicId}/1']`;
const EVENT_SELECTOR = eventSelector(EVENT_IDS[0]);
const HOVER_QUERY = "(hover: hover) and (pointer: fine)";

acceptance("Calendar event hover", function (needs) {
  let previewRequests;

  needs.user();
  needs.settings({
    calendar_enabled: true,
    discourse_events_enabled: true,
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
    const events = EVENT_IDS.map((topicId, index) => {
      const id = 67501 + index;
      const name = `Event ${index + 1} to preview`;
      const start = moment().add(1, "day").startOf("day").add(index, "hours");
      const startsAt = start.toISOString();
      const endsAt = start.clone().add(1, "hour").toISOString();

      return {
        id,
        name,
        starts_at: startsAt,
        ends_at: endsAt,
        occurrences: [{ starts_at: startsAt, ends_at: endsAt }],
        timezone: "UTC",
        creator: { id: 1, username: "admin", name: "Admin" },
        status: "public",
        should_display_invitees: false,
        post: {
          id,
          post_number: 1,
          url: `/t/event/${topicId}/1`,
          topic: { id: topicId, title: name },
        },
      };
    });

    server.get("/discourse-post-event/events", () =>
      helper.response({
        events: events.map((event) => ({ ...event, creator: null })),
      })
    );
    server.get("/discourse-post-event/events/:id", ({ params }) => {
      previewRequests++;
      return helper.response({
        event: events.find((event) => event.id === Number(params.id)),
      });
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

  test("passing over an event does not fetch its details", async function (assert) {
    await visit("/c/bug/1");
    const event = find(EVENT_SELECTOR);
    this.hoveredElement = event;
    event.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    this.hoveredElement = undefined;
    event.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
    await settled();

    assert.strictEqual(
      previewRequests,
      0,
      "a passing pointer makes no request"
    );
    assert.dom(".discourse-post-event").doesNotExist("no preview appears");
  });

  test("clicking the hovered event keeps the same preview open", async function (assert) {
    await visit("/c/bug/1");
    this.hoveredElement = find(EVENT_SELECTOR);
    await triggerEvent(this.hoveredElement, "mouseover");
    const preview = find(".discourse-post-event");
    assert.ok(preview, "hover opens the preview");

    await triggerEvent(this.hoveredElement, "pointerdown");
    await click(this.hoveredElement);
    this.hoveredElement = undefined;
    await triggerEvent(find(EVENT_SELECTOR), "mouseout");

    assert.strictEqual(previewRequests, 1, "click reuses the loaded details");
    assert.strictEqual(
      find(".discourse-post-event"),
      preview,
      "the preview stays mounted"
    );
    assert
      .dom("#category-events-calendar")
      .exists("click keeps the calendar open");
  });

  test("rapidly entering three events keeps the last preview dismissible", async function (assert) {
    await visit("/c/bug/1");

    for (const id of EVENT_IDS) {
      this.hoveredElement = find(eventSelector(id));
      this.hoveredElement.dispatchEvent(
        new MouseEvent("mouseover", { bubbles: true })
      );
    }
    await settled();

    assert.strictEqual(previewRequests, 1, "only the final event is requested");
    assert.dom(".discourse-post-event").hasTextContaining("Event 3 to preview");

    const lastEvent = this.hoveredElement;
    this.hoveredElement = undefined;
    await triggerEvent(lastEvent, "mouseout");
    assert.dom(".discourse-post-event").doesNotExist();
  });

  test("navigating away from an open preview destroys the calendar and menu", async function (assert) {
    await visit("/c/bug/1");
    this.hoveredElement = find(EVENT_SELECTOR);
    await triggerEvent(this.hoveredElement, "mouseover");
    assert.dom(".discourse-post-event").exists();

    this.hoveredElement = undefined;
    await visit("/latest");
    assert.dom("#category-events-calendar .fc").doesNotExist();
    assert.dom(".discourse-post-event").doesNotExist();

    await visit("/c/bug/1");
    this.hoveredElement = find(EVENT_SELECTOR);
    await triggerEvent(this.hoveredElement, "mouseover");
    assert
      .dom(".discourse-post-event")
      .exists("a new calendar can open a preview");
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

  test("the preview stays open while the pointer or focus is in the menu family", async function (assert) {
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

    await focus(".discourse-post-event .more-dropdown");
    this.hoveredElement = undefined;
    await triggerEvent(preview, "mouseout");
    assert
      .dom(".discourse-post-event")
      .exists("the preview remains open while its action has keyboard focus");

    await focus(eventSelector(EVENT_IDS[1]));
    assert
      .dom(".discourse-post-event")
      .doesNotExist(
        "the preview closes after focus also leaves the menu family"
      );
  });
});
