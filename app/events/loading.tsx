export default function EventsLoading() {
  return (
    <main className="nw" role="status" aria-live="polite" aria-busy="true">
      <header className="hx-glow nw-head">
        <h1 className="hx-title">Networking</h1>
      </header>
      <div className="nw-skel">
        <span className="hx-skel nw-skel__tiles" />
        <span className="hx-skel nw-skel__bar" />
        <span className="hx-skel nw-skel__cal" />
      </div>
      <span className="visually-hidden">Loading networking</span>
    </main>
  );
}
