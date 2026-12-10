import Link from 'next/link';

/** A hub address that names nothing (a mistyped type or post): a plain sentence and the way home, inside the hub's frame. */
export default function HubNotFound() {
  return (
    <div className="sh-panel sh-empty" role="status">
      <strong>Nothing here</strong>
      This address doesn’t match a page in the Social Hub.
      <Link className="sh-btn" href="/social">Back to the hub</Link>
    </div>
  );
}
