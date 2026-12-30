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
      asyncOut.innerHTML = '<div data-state="loading" role="status">Loading items…</div>';
      const mock = new URLSearchParams(location.search).get("mock") || "normal";
      try {
        const response = await fetch(`/api/items?mock=${encodeURIComponent(mock)}`);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        const items = Array.isArray(data.items) ? data.items : [];
        if (items.length === 0) {
          asyncOut.innerHTML = '<div data-state="empty">No results yet</div>';
          return;
        }
        asyncOut.innerHTML = `<ul>${items
          .map((item) => `<li>${String(item.name ?? "Item")}</li>`)
          .join("")}</ul>`;
      } catch {
        asyncOut.innerHTML =
          '<div data-state="error" role="alert">Could not load data. <button type="button">Retry</button></div>';
      }
    });
  }

  const form = document.querySelector("form[data-dp-form]");
  const input = document.getElementById("email");
  const error = document.getElementById("email-error");
  if (form && input && error) {
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const value = input.value.trim();
      const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
      if (!valid) {
        input.setAttribute("aria-invalid", "true");
        error.hidden = false;
      } else {
        input.setAttribute("aria-invalid", "false");
        error.hidden = true;
      }
    });
  }
});
