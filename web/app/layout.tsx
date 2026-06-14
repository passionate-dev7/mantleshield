import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import './globals.css';
import Nav from '../components/Nav';
import Providers from '../components/Providers';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  title: 'MantleShield / Smart Contract Audit and Gas Optimizer',
  description:
    'Mantle-native AI auditor. Runnable Foundry PoC exploits per finding. Measured EigenDA gas savings. ERC-8004 reputation-bonded verdicts.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`h-full ${geistSans.variable} ${geistMono.variable}`}>
      <body className="h-full bg-[#0a0a0f] text-[#e8e8e8] antialiased" style={{ fontFamily: 'var(--font-geist-sans), system-ui, sans-serif' }}>
        <Providers>
          <Nav />
          <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
            {children}
          </main>
          <footer className="border-t border-white/[0.06] mt-16">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 flex items-center justify-between flex-wrap gap-4 text-xs text-white/30" style={{ fontFamily: 'var(--font-geist-mono), monospace' }}>
              <span>MantleShield / Mantle Turing Test 2026</span>
              <div className="flex gap-4">
                <span>Mantle Sepolia 5003</span>
                <span>ERC-8004 Agent</span>
                <span>MIT License</span>
              </div>
            </div>
          </footer>
        </Providers>
      </body>
    </html>
  );
}
