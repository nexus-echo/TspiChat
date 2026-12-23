import { AlertCircle, Info } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '~/utils';

/** An inline note on the knowledge page. */
export default function Notice({
  tone = 'info',
  children,
}: {
  tone?: 'info' | 'warning';
  children: ReactNode;
}) {
  const Icon = tone === 'warning' ? AlertCircle : Info;
  return (
    <div
      className={cn(
        'flex items-start gap-2 rounded-lg border p-3 text-sm text-text-primary',
        tone === 'warning'
          ? 'border-status-warning-border bg-status-warning-subtle'
          : 'border-border-light bg-surface-secondary',
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0 text-text-secondary" aria-hidden="true" />
      <div className="min-w-0 flex-1 break-words">{children}</div>
    </div>
  );
}
