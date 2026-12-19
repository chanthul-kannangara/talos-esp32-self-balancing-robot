export default function StudioMark({ heading = false }) {
  const Wordmark = heading ? "h1" : "strong";
  return <div className="studio-mark">
    <svg width="28" height="28" viewBox="0 0 28 28" fill="currentColor" aria-hidden="true">
      <path d="M0 2h28v7H17.5v17h-7V9H0z" />
      <circle cx="4" cy="22" r="4" />
      <circle cx="24" cy="22" r="4" />
    </svg>
    <Wordmark>Talos One</Wordmark>
  </div>;
}
