import type { Metadata } from 'next';
import './globals.css';
import Nav from '../components/Nav';
import Providers from '../components/Providers';

export const metadata: Metadata = {
  title: 'MantleShield — Smart Contract Audit & Gas Optimizer',
  description:
    'Mantle-native AI auditor. Runnable Foundry PoC exploits per finding. Measured EigenDA gas savings. ERC-8004 reputation-bonded verdicts.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full">
      <body className="h-full bg-gray-50 text-gray-900 antialiased">
        <Providers>
          <Nav />
          <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
            {children}
          </main>
          <footer className="border-t border-gray-200 bg-white mt-16">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 flex items-center justify-between flex-wrap gap-4 text-xs text-gray-500">
              <span>MantleShield — Mantle Turing Test 2026, Track 5: AI DevTools</span>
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
