// The page's own script: the strip's two buttons. It touches nothing that is already on screen except the strip.
(() => {
  const strip = document.querySelector("[data-strip]");
  if (!(strip instanceof HTMLElement)) return;

  // Dismiss: the button is hidden in the static page (without a script it would do nothing).
  const dismiss = strip.querySelector("[data-dismiss]");
  if (dismiss instanceof HTMLElement) {
    dismiss.hidden = false;
    dismiss.addEventListener("click", () => {
      strip.hidden = true;
    });
  }

  // Load example notes: the overlay's own import, through its API. The same ids are not added twice.
  const load = strip.querySelector("[data-load-notes]");
  const status = strip.querySelector("[data-status]");
  if (!(load instanceof HTMLButtonElement) || !status) return;
  load.disabled = false;
  load.addEventListener("click", async () => {
    const overlay = /** @type {{ importNotes(text: string): { ok: boolean; added: number; message: string } } | undefined} */ (
      /** @type {any} */ (window).doodlNotes
    );
    if (!overlay) {
      status.textContent = "The notes overlay did not load.";
      return;
    }
    try {
      const response = await fetch("./example-notes.json", { cache: "no-store" });
      if (!response.ok) throw new Error(String(response.status));
      const result = overlay.importNotes(await response.text());
      status.textContent = result.message;
    } catch {
      status.textContent = "Could not load the example notes.";
    }
  });
})();
