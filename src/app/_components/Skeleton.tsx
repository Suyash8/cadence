export function SkeletonBlock({ className = "h-4 w-full" }: { className?: string }) {
  return <div className={`cadence-skeleton ${className}`} aria-hidden="true" />;
}

export function CardListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading content">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="cadence-card p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-4">
            <SkeletonBlock className="h-4 w-1/3" />
            <SkeletonBlock className="h-4 w-16" />
          </div>
          <SkeletonBlock className="h-3 w-3/4" />
        </div>
      ))}
    </div>
  );
}

export function WorkspaceSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading page">
      <div className="space-y-2">
        <SkeletonBlock className="h-7 w-56" />
        <SkeletonBlock className="h-4 w-80 max-w-full" />
      </div>
      <div className="cadence-card p-5 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <SkeletonBlock className="h-5 w-48" />
          <SkeletonBlock className="h-5 w-24" />
        </div>
        <SkeletonBlock className="h-2 w-full" />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5">
          <CardListSkeleton rows={3} />
        </div>
        <div className="lg:col-span-7">
          <div className="cadence-card p-5 space-y-4">
            <SkeletonBlock className="h-6 w-2/3" />
            <SkeletonBlock className="h-4 w-1/2" />
            <SkeletonBlock className="h-24 w-full" />
            <SkeletonBlock className="h-10 w-40" />
          </div>
        </div>
      </div>
    </div>
  );
}
