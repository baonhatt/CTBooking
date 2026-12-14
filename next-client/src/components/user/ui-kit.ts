/*
 * The look of the whole customer site (design "Mẫu 1 – Vũ trụ tối", chosen 11/12 on the home page; the other pages follow
 * it, docs/ke-hoach-giao-dien-web-khach-2026-12-11.md): one place for the classes the pages share, so they read as one
 * site. A page keeps its own layout; what repeats lives here. The colours also have Tailwind names (cs-navy, cs-deep…,
 * tailwind.config.ts) for classes a page writes itself.
 *
 * In this file, in order: section frame, page frame (pages other than home), section heading (eyebrow, title, lead),
 * cards, buttons, form fields, small parts, names from the admin.
 *
 * Colours (deep navy like the logo, lifted from the old near-black on 11/12; other pages follow them):
 *   page #0B1430 · deep band #070D22 · card #18264F → #121E42 (flat #15214A) · VR band #16123F with a purple glow
 *   · technology box #142250 · borders white/10
 *   accents: cyan-300 / blue-600 (films), amber-400 (packages), purple-400 / pink-500 (VR)
 * The old home page (before this design) is the git tag backup/home-truoc-thiet-ke-moi-20261211.
 */

// ==== SECTION FRAME ====
/** Width and padding of a section's content: 1280 px wide at most, 16 px sides on phones, 32 px from sm */
export const HOME_CONTAINER = 'mx-auto w-full max-w-[1280px] px-4 sm:px-8';
/** Vertical room of a section */
export const HOME_SECTION_Y = 'py-12 sm:py-20';
/*
 * The sections take turns on two backgrounds, so each one reads as its own block: the page's navy #0B1430 and a deeper
 * band #070D22 with a thin line above and below (VR has its own purple band). Order: hero (navy, picture) → films (deep)
 * → packages (navy) → VR (purple) → schedule (deep) → technology (navy, a lighter box). On top, one soft glow at the
 * top of a section in its own colour. Plain CSS gradients (no blur), so they cost nothing on weak phones.
 */
/** The deeper band of the turn-taking backgrounds */
export const HOME_BAND_DEEP = 'border-y border-white/[0.07] bg-[#070D22]';
/** Films: cyan, top right */
export const HOME_GLOW_FILMS = 'bg-[radial-gradient(55%_60%_at_92%_0%,rgba(34,211,238,0.13),transparent_70%)]';
/** Packages: warm amber, top left, to go with the amber eyebrow and the prices */
export const HOME_GLOW_PACKAGES = 'bg-[radial-gradient(50%_55%_at_6%_0%,rgba(251,191,36,0.10),transparent_70%)]';
/** Schedule: blue, top right */
export const HOME_GLOW_SCHEDULE = 'bg-[radial-gradient(55%_60%_at_90%_0%,rgba(59,130,246,0.16),transparent_70%)]';

// ==== PAGE FRAME (pages other than home) ====
/** Room above a page's content: the fixed header (56 / 68 / 84 px) plus 24 / 32 / 40 px */
export const PAGE_TOP = 'pt-20 sm:pt-[100px] lg:pt-[124px]';
/** Room below a page's content, above the footer */
export const PAGE_BOTTOM = 'pb-16 sm:pb-24';
/** A page's title (h1): smaller than the home titles, a page has one job */
export const PAGE_TITLE = 'font-display text-[28px] font-bold leading-[1.15] tracking-[-0.02em] text-white sm:text-[36px]';
/** The sentence under a page title */
export const PAGE_LEAD = 'mt-2 max-w-[640px] text-[15px] leading-relaxed text-slate-400';

// ==== SECTION HEADING ====
/**
 * The small capital line above a title; the section adds its colour (text-cyan-300, text-amber-400, text-purple-400).
 * A short bar of the same colour leads it, so the line reads as a section mark rather than one more line of text.
 */
export const HOME_EYEBROW =
  'flex items-center gap-2.5 text-xs font-bold uppercase tracking-[0.12em] before:h-0.5 before:w-6 before:shrink-0 before:rounded-full before:bg-current before:content-[""]';
/** A section title */
export const HOME_TITLE =
  'mt-2.5 font-display text-[30px] font-bold leading-[1.1] tracking-[-0.02em] text-white sm:text-[44px]';
/** The sentence under a title */
export const HOME_LEAD = 'mt-3 max-w-[620px] text-[15px] leading-relaxed text-slate-400';

// ==== CARDS ====
/** A card on the page background: packages, schedule, technology */
export const HOME_CARD =
  'rounded-[20px] border border-white/10 bg-gradient-to-b from-[#18264F] to-[#121E42]';
/** A flat card (inside a card, or the VR band) */
export const HOME_CARD_FLAT = 'rounded-[20px] border border-white/10 bg-[#15214A]';

// ==== BUTTONS ====
const HOME_BUTTON_BASE =
  'inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl px-4 font-bold text-white transition-[filter,transform] hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60';
/** Main action for films and film packages ("Đặt vé ngay") */
export const HOME_BUTTON_FILM = `${HOME_BUTTON_BASE} bg-gradient-to-r from-cyan-500 to-blue-600`;
/** Main action for VR ("Đặt vé ngay" of a VR package, "Trải nghiệm VR") */
export const HOME_BUTTON_VR = `${HOME_BUTTON_BASE} bg-gradient-to-r from-purple-500 to-pink-500`;
/** A quiet action next to a main one */
export const HOME_BUTTON_QUIET =
  'inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/[0.14] bg-white/[0.03] px-4 font-semibold text-slate-100 transition-colors hover:bg-white/[0.08]';

// ==== FORM FIELDS ====
/** A text field (also the look of components/ui/input) */
export const FIELD_INPUT =
  'h-12 w-full rounded-xl border border-white/15 bg-[#0E1838] px-4 text-[15px] text-white placeholder:text-slate-500 transition-colors focus-visible:border-cyan-300/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/25 disabled:cursor-not-allowed disabled:opacity-60';
/** The label above a field */
export const FIELD_LABEL = 'mb-1.5 block text-sm font-semibold text-slate-200';
/** The line under a field that says what went wrong */
export const FIELD_ERROR = 'mt-1.5 text-[13px] font-medium text-red-300';

// ==== SMALL PARTS ====
/** A small rounded label (number of people, length, "Mở chi tiết") */
export const HOME_CHIP = 'rounded-full bg-white/[0.06] px-2.5 py-1 text-xs font-semibold text-slate-300';
/** A price */
export const HOME_PRICE = 'font-display font-bold text-white';

// ==== NAMES FROM THE ADMIN ====
/** Short words kept in capitals when a name is turned from all capitals into title case */
const KEEP_CAPITALS = new Set(['VR', 'AR', '3D', '4D', '5D', '7D', '9D', '8K', '4K', 'HD', 'VIP', 'CGV', 'AEON', 'HN', 'HCM', 'BD']);

/**
 * A package or film name as the page shows it. Admins often type names in capitals ("VR DRAGON RIDER (ƯU ĐÃI COMBO 2
 * NGƯỜI)"), which shout next to the page's normal-case titles; such a name is shown in title case ("VR Dragon Rider (Ưu
 * Đãi Combo 2 Người)"), keeping short codes like VR, 8K and 9D. A name the admin typed in mixed case is left as it is.
 * Only the display changes: the data, search and the booking keep the admin's text.
 */
export function displayName(name: string): string {
  const text = String(name || '').trim();
  const hasLowercase = text !== text.toLocaleUpperCase('vi');
  if (!text || hasLowercase) return text;
  return text
    .toLocaleLowerCase('vi')
    .replace(/(^|[\s(\/\-–+])(\p{L}[\p{L}\d]*)/gu, (whole, before: string, word: string) => {
      const upper = word.toLocaleUpperCase('vi');
      if (KEEP_CAPITALS.has(upper)) return before + upper;
      return before + upper.charAt(0) + word.slice(1);
    })
    .replace(/\b(\d+[a-z])\b/g, (code: string) => (KEEP_CAPITALS.has(code.toUpperCase()) ? code.toUpperCase() : code));
}
