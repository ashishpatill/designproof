document.addEventListener("DOMContentLoaded", () => {
  const trigger = document.querySelector(".menu-trigger");
  const popover = document.querySelector(".popover");
  if (!trigger || !popover) return;
  trigger.addEventListener("click", () => {
    const opening = popover.hasAttribute("hidden");
    if (opening) popover.removeAttribute("hidden");
    else popover.setAttribute("hidden", "");
    trigger.setAttribute("aria-expanded", String(opening));
  });
});
