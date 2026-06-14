'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ConnectButton } from './ConnectButton';
import { cn } from '../lib/utils';

const links = [
  { href: '/', label: 'Audit' },
  { href: '/explorer', label: 'Explorer' },
  { href: '/redteam', label: 'Red-Team' },
  { href: '/agent', label: 'Agent' },
];

export default function Nav() {
  const pathname = usePathname();

  return (
    <header className="border-b border-white/[0.06] bg-[#0a0a0f]/80 backdrop-blur-sm sticky top-0 z-40">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between">
        <div className="flex items-center gap-8">
          <Link href="/" className="flex items-center gap-2 font-semibold text-lg tracking-tight">
            <span className="text-white">MantleShield</span>
            <span
              className="ml-1 text-xs font-normal px-1.5 py-0.5 rounded border border-red-500/30 text-red-400"
              style={{ fontFamily: 'var(--font-geist-mono), monospace' }}
            >
              Sepolia
            </span>
          </Link>
          <nav className="hidden sm:flex items-center gap-1">
            {links.map(({ href, label }) => (
              <Link
                key={href}
                href={href}
                className={cn(
                  'px-3 py-1.5 rounded text-sm font-medium transition-colors relative',
                  pathname === href
                    ? 'text-white'
                    : 'text-white/40 hover:text-white',
                )}
              >
                {label}
                {pathname === href && (
                  <span className="absolute bottom-0 left-3 right-3 h-0.5 bg-red-500 rounded-full" />
                )}
              </Link>
            ))}
          </nav>
        </div>
        <ConnectButton />
      </div>
    </header>
  );
}
