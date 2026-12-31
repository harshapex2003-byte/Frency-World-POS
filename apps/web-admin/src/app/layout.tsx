import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Frency World Admin Cloud — Smart POS & ERP Pro',
  description: '24/7 Remote Online Admin Dashboard for Frency World by Harsh Apex Digital Solutions',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Noto+Sans+Sinhala:wght@400;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen antialiased">{children}<script async src="/newyear-2027.js" data-tz="+05:30" data-app="^/" /></body>
    </html>
  );
}
