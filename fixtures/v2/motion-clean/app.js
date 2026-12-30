document.addEventListener("DOMContentLoaded", () => {
  const trigger = document.querySelector('[data-dp-motion="trigger"]');
  const status = document.getElementById("motion-status");
  if (trigger && status) {
    let count = 0;
    trigger.addEventListener("click", () => {
      count += 1;
      status.textContent = `Advanced ${count}`;
    });
  }
});
