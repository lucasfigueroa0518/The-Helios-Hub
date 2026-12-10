import '../dashboards.css';

/** The client-facing dashboard keeps its own look (Roboto + dashboards.css), unchanged. Moved here from the
 *  dashboards root layout so admin pages don't load it (migration 10). */
export default function ClientDashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <link
        href="https://fonts.googleapis.com/css2?family=Roboto:wght@300;400;500;700;900&display=swap"
        rel="stylesheet"
      />
      <div className="dashboards-root">{children}</div>
    </>
  );
}
