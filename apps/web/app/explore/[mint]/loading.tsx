/** Shown the moment a coin is clicked, until its stored data arrives. */
export default function Loading() {
  const block = "animate-pulse rounded-2xl bg-black/5 dark:bg-white/5";
  return (
    <div className="flex flex-col gap-6" role="status" aria-label="Loading coin">
      <div className="flex items-center gap-3">
        <div className="h-12 w-12 animate-pulse rounded-full bg-black/5 dark:bg-white/5" />
        <div className={`h-8 w-48 ${block}`} />
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className={`h-16 ${block}`} />
        ))}
      </div>
      <div className={`h-[480px] ${block}`} />
    </div>
  );
}
