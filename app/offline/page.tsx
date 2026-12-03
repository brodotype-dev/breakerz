import Link from 'next/link';
import { WifiOff } from 'lucide-react';

export const metadata = {
  title: 'Offline — BreakIQ',
  description: 'BreakIQ needs a connection to load live break data.',
};

export const dynamic = 'force-static';

export default function OfflinePage() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background text-foreground p-6">
      <div className="max-w-sm w-full text-center space-y-4">
        {/* Was blue-500 -> purple-500, a gradient fill on a logo tile in the
            Tailwind brights the 2026-09-27 palette muting replaced. */}
        <div className="mx-auto flex size-16 items-center justify-center rounded-xl border border-rule-strong bg-sel">
          <WifiOff className="size-7 text-ink3" strokeWidth={1.75} />
        </div>
        <h1 className="text-xl font-semibold">You&apos;re offline</h1>
        <p className="text-sm text-muted-foreground">
          BreakIQ needs a connection to pull live pricing and break data. Reconnect and try again.
        </p>
        <Link
          href="/"
          className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90"
        >
          Retry
        </Link>
      </div>
    </div>
  );
}
