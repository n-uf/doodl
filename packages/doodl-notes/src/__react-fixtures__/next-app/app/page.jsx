export default function Page() {
  return (
    <main style={{ maxWidth: 720, margin: "0 auto", padding: 24 }}>
      <h1>Next fixture</h1>
      <p>A tiny App Router page with the notes overlay mounted by a React component in the layout.</p>
      <button
        type="button"
        data-testid="cta"
        style={{ padding: "10px 18px", background: "#2b5cff", color: "#fff", border: 0, borderRadius: 8, font: "inherit" }}
      >
        Start free trial
      </button>
    </main>
  );
}
