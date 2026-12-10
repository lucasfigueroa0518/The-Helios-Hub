/** Skeleton of the page (migration 14): head, controls, number strip and two sheets. */
export default function ResourceTrackerLoading() {
  const tile = (
    <div className="hx-tile">
      <span className="hx-skel hx-sheen" style={{ display: 'block', width: '60%', height: 12 }} />
      <span className="hx-skel hx-sheen" style={{ display: 'block', width: '40%', height: 24, marginTop: 10 }} />
    </div>
  );
  return (
    <main className="app-shell">
      <div className="hx rt" aria-busy="true" aria-label="Loading Resource Tracker">
        <header className="rt-pagehead hx-glow">
          <h1 className="hx-title">Resource Tracker</h1>
          <p className="hx-muted">How people use the free tools on heliosgroup.ai</p>
        </header>
        <div className="hx-tiles">{tile}{tile}{tile}{tile}</div>
        <div className="rt-sheet"><span className="hx-skel hx-sheen" style={{ display: 'block', height: 220 }} /></div>
        <div className="rt-sheet"><span className="hx-skel hx-sheen" style={{ display: 'block', height: 120 }} /></div>
      </div>
    </main>
  );
}
