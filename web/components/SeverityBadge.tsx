import { SEVERITY_COLORS, SEVERITY_DOT, type SeverityLevel } from '../lib/types';
import { cn } from '../lib/utils';

interface SeverityBadgeProps {
  severity: SeverityLevel;
  className?: string;
}

export function SeverityBadge({ severity, className }: SeverityBadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 text-xs font-semibold px-2 py-0.5 rounded border',
        SEVERITY_COLORS[severity],
        className,
      )}
    >
      <span className={cn('w-1.5 h-1.5 rounded-full', SEVERITY_DOT[severity])} />
      {severity}
    </span>
  );
}
