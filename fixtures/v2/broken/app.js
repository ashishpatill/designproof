const CLIENT_COLOR = "#ff0066";

const COPY = {
  headline: "Trusted by 10,000+ teams",
  sub: "10x faster reporting — seamlessly",
  filler: "Lorem ipsum dolor sit amet",
};

document.addEventListener("DOMContentLoaded", () => {
  const trigger = document.querySelector(".menu-trigger");
  const popover = document.querySelector(".popover");
  if (trigger && popover) {
    trigger.addEventListener("click", () => {
      const opening = popover.hasAttribute("hidden");
      if (opening) popover.removeAttribute("hidden");
      else popover.setAttribute("hidden", "");
      trigger.setAttribute("aria-expanded", String(opening));
    });
  }
  const menuBtn = document.querySelector(".icon-btn");
  if (menuBtn) menuBtn.style.color = "#123456";
  document.documentElement.dataset.fixtureColor = CLIENT_COLOR;
  document.documentElement.dataset.fixtureCopy = COPY.headline;
});
