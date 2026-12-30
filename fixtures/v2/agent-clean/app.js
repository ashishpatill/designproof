document.addEventListener("DOMContentLoaded", () => {
  const state = {
    streaming: false,
    tokens: 0,
    sends: 0,
    approvals: 0,
    scrollLocksReleased: 0,
  };
  let timer = null;
  let lock = true;
  const messages = document.querySelector("[data-dp-scroll-container]");
  const target = document.querySelector("[data-dp-stream-target]");
  const textarea = document.querySelector("[data-dp-composer-input]");
  const approval = document.querySelector("[data-dp-approval]");

  function atBottom() {
    if (!messages) return true;
    return messages.scrollHeight - messages.scrollTop - messages.clientHeight < 40;
  }

  function appendToken() {
    if (!state.streaming || !target) return;
    state.tokens += 1;
    target.textContent = `${target.textContent ?? ""}${state.tokens === 1 ? "" : " "}token-${state.tokens}`;
    if (lock && messages) messages.scrollTop = messages.scrollHeight;
  }

  function startStream() {
    if (state.streaming) return;
    state.streaming = true;
    lock = true;
    if (target) target.textContent = "";
    if (messages) messages.scrollTop = messages.scrollHeight;
    timer = window.setInterval(appendToken, 40);
  }

  function stopStream() {
    state.streaming = false;
    if (timer !== null) {
      window.clearInterval(timer);
      timer = null;
    }
    const stopButton = document.querySelector("[data-dp-stop]");
    if (stopButton) stopButton.textContent = "Stopped";
  }

  if (messages) {
    messages.addEventListener(
      "wheel",
      (event) => {
        if (event.deltaY < 0 && state.streaming) {
          lock = false;
          state.scrollLocksReleased += 1;
        }
      },
      { passive: true },
    );
    messages.addEventListener("keydown", (event) => {
      if (["PageUp", "Home", "ArrowUp"].includes(event.key) && state.streaming) {
        lock = false;
        state.scrollLocksReleased += 1;
      }
    });
  }

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && state.streaming) {
      event.preventDefault();
      stopStream();
    }
  });

  const sendButton = document.querySelector("[data-dp-send]");
  if (sendButton) {
    sendButton.addEventListener("click", () => {
      state.sends += 1;
      startStream();
    });
    sendButton.addEventListener("click", () => {
      const stopButton = document.querySelector("[data-dp-stop]");
      if (stopButton) stopButton.textContent = "Stop";
    });
  }
  const stopButton = document.querySelector("[data-dp-stop]");
  if (stopButton) stopButton.addEventListener("click", stopStream);

  if (textarea) {
    const resize = () => {
      textarea.style.height = "auto";
      const next = Math.min(160, Math.max(44, textarea.scrollHeight));
      textarea.style.height = `${next}px`;
    };
    textarea.addEventListener("input", resize);
    textarea.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        if (textarea.value.trim().length === 0) return;
        state.sends += 1;
        textarea.value = "";
        resize();
        const stop = document.querySelector("[data-dp-stop]");
        if (stop) stop.textContent = "Stop";
        startStream();
      }
    });
    resize();
  }

  document.querySelectorAll("[data-chip-remove]").forEach((button) => {
    button.addEventListener("click", () => {
      const chip = button.closest("[data-dp-chip]");
      if (chip) chip.remove();
    });
  });

  const approvalOpen = document.querySelector("[data-dp-approval-open]");
  function openApproval() {
    if (approval) approval.hidden = false;
    const approve = document.getElementById("approve-button");
    if (approve) approve.focus();
  }
  if (approvalOpen) approvalOpen.addEventListener("click", openApproval);
  const approveButton = document.getElementById("approve-button");
  if (approveButton) {
    approveButton.addEventListener("click", () => {
      state.approvals += 1;
      if (approval) approval.hidden = true;
    });
  }
  const rejectButton = document.getElementById("reject-button");
  if (rejectButton) {
    rejectButton.addEventListener("click", () => {
      if (approval) approval.hidden = true;
    });
  }

  window.__dpAgent = {
    startStream,
    stopStream,
    openApproval,
    getState: () => ({ ...state }),
  };
});
