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
    <header className="border-b border-gray-200 bg-white sticky top-0 z-40">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between">
        <div className="flex items-center gap-8">
          <Link href="/" className="flex items-center gap-2 font-bold text-lg tracking-tight">
            <span className="text-mantle-700">Mantle</span>
            <span className="text-gray-900">Shield</span>
            <span className="ml-1 text-xs font-normal px-1.5 py-0.5 bg-mantle-100 text-mantle-700 rounded">
              Sepolia
            </span>
          </Link>
          <nav className="hidden sm:flex items-center gap-1">
            {links.map(({ href, label }) => (
              <Link
                key={href}
                href={href}
                className={cn(
                  'px-3 py-1.5 rounded text-sm font-medium transition-colors',
                  pathname === href
                    ? 'bg-mantle-50 text-mantle-700'
                    : 'text-gray-600 hover:text-gray-900 hover:bg-gray-50',
                )}
              >
                {label}
              </Link>
            ))}
          </nav>
        </div>
        <ConnectButton />
      </div>
    </header>
  );
}
