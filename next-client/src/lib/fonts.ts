import { Inter, Roboto_Mono, Space_Grotesk } from 'next/font/google';

/*
 * The one font of the customer site (C24). next/font serves Inter under an internal name ("__Inter_…"), so the name
 * "Inter" written in CSS found nothing and fell back to the system font (Segoe UI on Windows) wherever a class asked
 * for it. The font is exposed as the CSS variable --font-inter on <html>; Tailwind's font-sans and the body use that
 * variable, so every text (pages, dialogs, toasts, portals, the error and maintenance pages) gets the same font.
 * Used by app/layout.tsx and app/global-error.tsx (which draws its own <html>).
 */
export const inter = Inter({
  subsets: ['latin', 'vietnamese'],
  display: 'swap',
  variable: '--font-inter'
});

/*
 * The one font for codes the customer reads character by character (booking code, transfer content CS…, account
 * number, a typed voucher code), loaded too so it looks the same on every computer (a system monospace font differs
 * from one to another). Used only through the `code-text` class (globals.css), which also fixes weight and spacing.
 */
export const codeFont = Roboto_Mono({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-code'
});

/*
 * Headings of the home page (section titles, prices): a wider geometric face over the Inter body text, through the
 * `font-display` class (tailwind.config.ts). Has Vietnamese.
 */
export const displayFont = Space_Grotesk({
  subsets: ['latin', 'vietnamese'],
  weight: ['500', '700'],
  display: 'swap',
  variable: '--font-display'
});

/** All font variables, for the <html> element */
export const fontVariables = `${inter.variable} ${codeFont.variable} ${displayFont.variable}`;
