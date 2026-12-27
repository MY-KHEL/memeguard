/** Phishing defense: always show the expected origin so spoofed hosts are obvious. */
export function OfficialDomain() {
  const configured = process.env.NEXT_PUBLIC_APP_ORIGIN?.trim();
  const label = configured ? stripProtocol(configured) : null;
  if (!label) return null;
  return (
    <span
      className="hidden max-w-[9rem] truncate font-mono text-[10px] text-muted-foreground md:inline"
      title={`Official site: ${label}. If the address bar shows a different host, leave.`}
    >
      {label}
    </span>
  );
}

function stripProtocol(url: string): string {
  return url.replace(/^https?:\/\//i, "").replace(/\/$/, "");
}
