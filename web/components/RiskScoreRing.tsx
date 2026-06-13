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
            stroke="#e5e7eb"
            strokeWidth={strokeWidth}
          />
          {/* Progress */}
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={
              score >= 80
                ? '#dc2626'
                : score >= 60
                ? '#ea580c'
                : score >= 40
                ? '#ca8a04'
                : score >= 20
                ? '#16a34a'
                : '#2563eb'
            }
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
            style={{ transition: 'stroke-dashoffset 0.5s ease' }}
          />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center">
          <span className={cn('text-xl font-bold', color)}>{score}</span>
        </div>
      </div>
      <p className={cn('text-xs font-medium', color)}>{label}</p>
    </div>
  );
}
