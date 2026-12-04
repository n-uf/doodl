// A tiny Vite + React app that mounts <DoodlNotes /> (default settings, no props but a recorder for the notes).
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { DoodlNotes } from "@n-uf/doodl-notes/react";

function App() {
  const [on, setOn] = useState(true);
  return (
    <main>
      <h1>Vite fixture</h1>
      <p id="copy">A tiny app with the notes overlay mounted by a React component.</p>
      <button type="button" className="cta" data-testid="cta">Start free trial</button>{" "}
      <button type="button" id="toggle" onClick={() => setOn((value) => !value)}>
        {on ? "Remove the overlay" : "Add the overlay"}
      </button>
      {on && <DoodlNotes onChange={(doc) => (window.__notes = doc)} />}
    </main>
  );
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
