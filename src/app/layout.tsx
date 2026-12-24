import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { appUrl } from '@/server/env';
import './globals.css';

/** Every page depends on who is asking, so none may be saved and shown to someone else */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: { default: 'Motion Dojo Meet', template: '%s | Motion Dojo Meet' },
  description: 'Learn together. Create better. Live classes for Black Belt in Motion Design.',
  metadataBase: new URL(appUrl()),
  icons: { icon: '/favicon.png', apple: '/icon-192.png' },
  robots: { index: false, follow: false }, // members only
};
export const viewport: Viewport = { themeColor: '#ffffff', viewportFit: 'cover', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Sora:wght@400;500;600;700&display=swap" />
        <link rel="stylesheet" href="https://api.fontshare.com/v2/css?f[]=clash-display@500,600&display=swap" />
      </head>
      <body>{children}</body>
    </html>
  );
}
