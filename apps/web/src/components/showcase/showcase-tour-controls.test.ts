import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Showcase tour controls: the dot row is a fine-pointer scrubber, while touch
 * screens get a two-button pager with a 44px touch floor. Both must keep the
 * specimen visible long enough to read after a manual pick.
 */
const ROOT = join(__dirname, "../..");
const COMPONENT = readFileSync(join(__dirname, "ShowcaseAnthologyReel.tsx"), "utf8");
const CSS = readFileSync(join(ROOT, "app/showcase/showcase.css"), "utf8");

function ruleBody(css: string, selector: string): string {
  const start = css.indexOf(`${selector} {`);
  if (start === -1) throw new Error(`missing rule: ${selector}`);
  const open = css.indexOf("{", start);
  const close = css.indexOf("}", open);
  return css.slice(open + 1, close);
}

function mediaBody(css: string, prelude: string): string {
  const start = css.indexOf(prelude);
  if (start === -1) throw new Error(`missing media block: ${prelude}`);
  const open = css.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < css.length; i += 1) {
    if (css[i] === "{") depth += 1;
    if (css[i] === "}") {
      depth -= 1;
      if (depth === 0) return css.slice(open + 1, i);
    }
  }
  throw new Error(`unbalanced media block: ${prelude}`);
}

function remValue(body: string, prop: string): number {
  const m = body.match(new RegExp(`${prop}:\\s*([0-9.]+)rem`));
  if (!m) throw new Error(`missing ${prop} in rem`);
  return Number(m[1]);
}

function pxValue(body: string, prop: string): number {
  const m = body.match(new RegExp(`${prop}:\\s*([0-9.]+)px`));
  if (!m) throw new Error(`missing ${prop} in px`);
  return Number(m[1]);
}

describe("showcase tour controls", () => {
  it("draws the dot on ::before so the button can own a larger hit area", () => {
    const button = ruleBody(CSS, ".sx-anthology-dots button");
    expect(button).toContain("background: transparent");

    const dot = ruleBody(CSS, ".sx-anthology-dots button::before");
    expect(dot).toContain("content: \"\"");
    expect(dot).toContain("border-radius: 999px");

    // WCAG 2.5.8 AA floor: 24px in both directions on a fine pointer.
    expect(remValue(button, "width")).toBeGreaterThanOrEqual(1.5);
    expect(remValue(button, "height")).toBeGreaterThanOrEqual(1.5);
  });

  it("gives the touch pager a 44px floor and swaps it in for dots on touch screens", () => {
    const pagerBtn = ruleBody(CSS, ".sx-pager-btn");
    expect(pxValue(pagerBtn, "min-width")).toBeGreaterThanOrEqual(44);
    expect(pxValue(pagerBtn, "min-height")).toBeGreaterThanOrEqual(44);

    const media = mediaBody(CSS, "@media (max-width: 720px), (pointer: coarse)");
    expect(media).toContain(".sx-anthology-dots");
    expect(media).toContain("display: none");
    expect(media).toContain(".sx-anthology-pager");
    expect(media).toContain("display: flex");
  });

  it("labels the tour groups and both pager buttons", () => {
    expect(COMPONENT).toContain('role="group" aria-label="Specimen tour"');
    expect(COMPONENT).toContain('role="group" aria-label="Specimen pager"');
    expect(COMPONENT).toContain('aria-label="Previous specimen"');
    expect(COMPONENT).toContain('aria-label="Next specimen"');
    expect(COMPONENT).toContain("aria-current={i === idx ? \"true\" : undefined}");
  });

  it("holds autoplay after a manual pick and whenever focus is inside the reel", () => {
    expect(COMPONENT).toContain("!inView || hovering || focused || held");
    expect(COMPONENT).toContain("onFocus={() => setFocused(true)}");
    expect(COMPONENT).toContain("setHeld(true)");
    expect(COMPONENT).not.toContain("onClick={() => setIdx(i)}");
    expect(COMPONENT).toContain("onClick={() => pick(i)}");
  });
});
