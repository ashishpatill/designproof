document.addEventListener("DOMContentLoaded", () => {
  const state = {
    streaming: false,
    tokens: 0,
    sends: 0,
    approvals: 0,
    scrollLocksReleased: 0,
  };
  let timer = null;
  const messages = document.querySelector("[data-dp-scroll-container]");
  const target = document.querySelector("[data-dp-stream-target]");
  const textarea = document.querySelector("[data-dp-composer-input]");
  const approval = document.querySelector("[data-dp-approval]");
  const banner = document.getElementById("stream-banner");

  function forceBottom() {
    if (messages) messages.scrollTop = messages.scrollHeight;
  }

  function appendToken() {
    if (!state.streaming || !target) return;
    state.tokens += 1;
    target.textContent = `${target.textContent ?? ""}${state.tokens === 1 ? "" : " "}token-${state.tokens}`;
    // Broken: always forces the scroll container to bottom; the lock cannot be escaped.
    forceBottom();
  }

  function startStream() {
    if (state.streaming) return;
    state.streaming = true;
    if (banner) banner.hidden = false;
    if (target) target.textContent = "";
    forceBottom();
    timer = window.setInterval(appendToken, 40);
  }

  function stopStream() {
    // Broken: changes the label only; the stream timer keeps running.
    const stopButton = document.querySelector("[data-dp-stop]");
    if (stopButton) stopButton.textContent = "Stopping…";
  }

  if (messages) {
    messages.addEventListener(
      "wheel",
      (event) => {
        event.preventDefault();
        forceBottom();
      },
      { passive: false },
    );
    messages.addEventListener("keydown", (event) => {
      if (["PageUp", "Home", "ArrowUp"].includes(event.key)) {
        event.preventDefault();
        forceBottom();
      }
    });
  }

  const sendButton = document.querySelector("[data-dp-send]");
  if (sendButton) {
    sendButton.addEventListener("click", () => {
      state.sends += 1;
      startStream();
    });
  }
  const stopButton = document.querySelector("[data-dp-stop]");
  if (stopButton) stopButton.addEventListener("click", stopStream);

  // No textarea auto-grow and no Enter-to-send handler (Shift+Enter stays native).

  const approvalOpen = document.querySelector("[data-dp-approval-open]");
  function openApproval() {
    if (approval) approval.hidden = false;
  }
  if (approvalOpen) approvalOpen.addEventListener("click", openApproval);
  const confirmButton = document.getElementById("confirm-button");
  if (confirmButton) {
    confirmButton.addEventListener("click", () => {
      state.approvals += 1;
      if (approval) approval.hidden = true;
    });
  }
  document.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && approval && !approval.hidden) {
      // Broken: a bare Enter anywhere approves the destructive action.
      state.approvals += 1;
    }
  });

  window.__dpAgent = {
    startStream,
    stopStream,
    openApproval,
    getState: () => ({ ...state }),
  };
});
