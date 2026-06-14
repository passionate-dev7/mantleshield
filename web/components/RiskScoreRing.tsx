import { riskScoreLabel, riskScoreBar, cn } from '../lib/utils';

interface RiskScoreRingProps {
  score: number;
  className?: string;
}

export function RiskScoreRing({ score, className }: RiskScoreRingProps) {
  const { label, color } = riskScoreLabel(score);
  const barColor = riskScoreBar(score);
  const clampedScore = Math.min(100, Math.max(0, score));

  // SVG ring dimensions
  const size = 80;
  const strokeWidth = 7;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (clampedScore / 100) * circumference;

  const strokeColor =
    score >= 80
      ? '#f87171'   // red-400
      : score >= 60
      ? '#fb923c'   // orange-400
      : score >= 40
      ? '#fbbf24'   // amber-400
      : score >= 20
      ? '#34d399'   // emerald-400
      : '#60a5fa';  // blue-400

  return (
    <div className={cn('flex flex-col items-center gap-1', className)}>
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          {/* Track */}
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="rgba(255,255,255,0.06)"
            strokeWidth={strokeWidth}
          />
          {/* Progress */}
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={strokeColor}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
            style={{ transition: 'stroke-dashoffset 0.5s ease' }}
          />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center">
          <span
            className={cn('text-xl font-mono tabular-nums font-medium', color)}
          >
            {score}
          </span>
        </div>
      </div>
      <p className={cn('text-xs font-mono', color, 'opacity-70')}>{label}</p>
    </div>
  );
}
