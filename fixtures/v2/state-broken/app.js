document.addEventListener("DOMContentLoaded", () => {
  const params = new URLSearchParams(location.search);
  document.documentElement.dataset.dpRole = params.get("role") || "guest";

  const longCard = document.getElementById("long-card");
  const longNote = document.getElementById("long-note");
  if (params.get("long") === "1") {
    const longToken = "quarterly-reconciliation-identifier-".repeat(14);
    if (longCard) longCard.textContent = `Run summary ${longToken}`;
    if (longNote) longNote.textContent = `Notes ${longToken} ${longToken}`;
  }

  const loadButton = document.getElementById("load-items");
  const asyncOut = document.getElementById("async-out");
  if (loadButton && asyncOut) {
    loadButton.addEventListener("click", async () => {
      const mock = new URLSearchParams(location.search).get("mock") || "normal";
      try {
        const response = await fetch(`/api/items?mock=${encodeURIComponent(mock)}`);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        const items = Array.isArray(data.items) ? data.items : [];
        asyncOut.textContent = `Loaded ${items.length}`;
      } catch {
        asyncOut.textContent = "Loaded 0";
      }
    });
  }

  const form = document.querySelector("form[data-dp-form]");
  if (form) {
    // No validation feedback is rendered and aria-invalid is never set.
    form.addEventListener("submit", (event) => event.preventDefault());
  }
});
