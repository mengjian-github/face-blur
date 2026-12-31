// Visible last-updated marker for pages whose copy carries a revision date.
// Renders a machine-readable <time dateTime> so the date also appears in the
// page's structured data consumers and screen readers.

export default function LastUpdated({ date }: { date?: string }) {
  if (!date) return null;
  const d = new Date(`${date}T00:00:00Z`);
  const label = Number.isNaN(d.getTime())
    ? date
    : d.toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      });
  return (
    <p className="updated">
      Last updated <time dateTime={date}>{label}</time>
    </p>
  );
}
