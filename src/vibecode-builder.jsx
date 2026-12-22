import { useState, useCallback, useRef, useEffect } from "react";

// Some browsers (e.g. Arc Search's in-app view) expose `localStorage` but throw
// SecurityError/QuotaExceededError on every read or write. Probe once and keep an
// in-memory copy of everything so saves still work for the session even then.
const memoryStore = new Map();
let localStorageAvailable = null;
function canUseLocalStorage() {
  if (localStorageAvailable !== null) return localStorageAvailable;
  try {
    const testKey = "__storage_test__";
    localStorage.setItem(testKey, "1");
    localStorage.removeItem(testKey);
    localStorageAvailable = true;
  } catch (e) {
    console.error("localStorage is blocked in this browser, falling back to in-memory storage (saves won't survive a reload):", e);
    localStorageAvailable = false;
  }
  return localStorageAvailable;
}

const store = {
  async get(key) {
    if (typeof window === "undefined") return null;
    if (window.storage) {
      try { return await window.storage.get(key); } catch (e) { console.error("storage.get failed", e); return null; }
    }
    if (!canUseLocalStorage()) return memoryStore.has(key) ? { key, value: memoryStore.get(key) } : null;
    try {
      const v = localStorage.getItem(key);
      return v === null ? null : { key, value: v };
    } catch (e) {
      console.error("localStorage.getItem failed", e);
      return memoryStore.has(key) ? { key, value: memoryStore.get(key) } : null;
    }
  },
  async set(key, value) {
    if (typeof window === "undefined") return null;
    if (window.storage) {
      try { return await window.storage.set(key, value); } catch (e) { console.error("storage.set failed", e); return null; }
    }
    memoryStore.set(key, value);
    if (!canUseLocalStorage()) return { key, value, persistent: false };
    try {
      localStorage.setItem(key, value);
      return { key, value, persistent: true };
    } catch (e) {
      console.error("localStorage.setItem failed, kept in-memory only", e);
      return { key, value, persistent: false };
    }
  },
  async delete(key) {
    if (typeof window === "undefined") return null;
    if (window.storage) {
      try { return await window.storage.delete(key); } catch (e) { console.error("storage.delete failed", e); return null; }
    }
    memoryStore.delete(key);
    if (canUseLocalStorage()) {
      try { localStorage.removeItem(key); } catch (e) { console.error("localStorage.removeItem failed", e); }
    }
    return { key, deleted: true };
  },
  async list(prefix = "") {
    if (typeof window === "undefined") return { keys: [] };
    if (window.storage) {
      try { return await window.storage.list(prefix); } catch (e) { console.error("storage.list failed", e); return { keys: [] }; }
    }
    const keys = new Set();
    if (canUseLocalStorage()) {
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.startsWith(prefix)) keys.add(k);
        }
      } catch (e) { console.error("localStorage enumeration failed", e); }
    }
    for (const k of memoryStore.keys()) { if (k.startsWith(prefix)) keys.add(k); }
    return { keys: [...keys], prefix };
  },
};

const NICHES = [
  "HVAC", "Plumbing", "Roofing", "Electrical", "Painting", "Junk Removal",
  "Solar", "Garage Door", "Water Damage / Restoration", "Locksmith",
  "Pest Control", "Appliance Repair", "Flooring", "Towing", "Tile",
  "Landscaping", "Fencing", "Pressure Washing", "Med Spa", "Cleaning",
  "General Contractor", "Other"
];

const EMPTY_FORM = {
  businessName: "", niche: "", nicheOther: "", description: "",
  ownerName: "", ownerStory: "", phone: "", email: "", address: "",
  hours: "Mon-Fri 8AM-5PM", website: "",
  googleBusinessLink: "", googleMapsEmbed: "",
  services: ["", "", "", ""],
  serviceAreas: "",
  yearsInBusiness: "", differentiators: "",
  socialInstagram: "", socialFacebook: "", socialBBB: "", socialTiktok: "", socialYelp: "",
  brandColors: "", brandFonts: "", brandTone: "Professional and approachable",
  additionalNotes: "",
};

function migrateForm(rawForm) {
  const merged = { ...EMPTY_FORM, ...rawForm };
  const legacyBits = [
    rawForm.qualifications,
    rawForm.guarantees,
    rawForm.reviewRating && `Google rating: ${rawForm.reviewRating}`,
    rawForm.reviewCount && `${rawForm.reviewCount} reviews`,
    rawForm.jobsCompleted && `${rawForm.jobsCompleted} jobs completed`,
  ].filter(Boolean).join(". ");
  if (legacyBits && !merged.differentiators) {
    merged.differentiators = legacyBits;
  } else if (legacyBits && merged.differentiators && !merged.differentiators.includes(legacyBits)) {
    merged.differentiators = `${merged.differentiators}. ${legacyBits}`;
  }
  return merged;
}

const PIPELINE_STAGES = [
  { id: "website", label: "Website Prompt", icon: "🌐", desc: "Full build prompt for Lovable / Bolt / v0 / GHL", color: "#4F7CFF" },
  { id: "animation", label: "Animation Prompt", icon: "✨", desc: "Scroll animations, liquid glass, 21st.dev components", color: "#A78BFA" },
  { id: "presentation", label: "Sales Presentation", icon: "📊", desc: "HTML pitch page to send or screen-share", color: "#D97757" },
  { id: "outreach", label: "Sales Outreach", icon: "📨", desc: "Contact research + outreach sequence + script", color: "#34D399" },
];

function getSystemPrompt(stage) {
  if (stage === "website") { 
    return `You are VirtexDigital's website prompt generator. Produce ONE complete, self-contained build prompt for a low-capability "vibecoding" AI website builder (Lovable, Bolt, v0, GHL builder). The prompt must build a complete contractor/service-business website. Follow the blueprint below exactly -- do not add, remove, reorder, or combine pages or sections.

SITE STRUCTURE -- list every route as a sitemap at the top of the prompt, then build EXACTLY these pages, no combining, no skipping:
1. Homepage (/) -- sections in this exact order: Hero, Our Services, About Us, Our Simple 3 Step Process, Photo Gallery Preview, Contact/CTA Banner, Footer.
2. ONE dedicated page per service (template at /service-1, duplicated for every service listed -- e.g. /service-2, /service-3...). Never combine two services onto one page.
3. ONE dedicated page per service area (template at /service-area-1, duplicated for every city/area listed -- e.g. /service-area-2, /service-area-3...). Never combine two areas onto one page.
4. Gallery page (/gallery).
5. Contact page (/contact).
The builder must create a separate file/route for every single service and every single area. If there are 6 services, there are 6 service pages. If there are 8 areas, there are 8 area pages. Non-negotiable for SEO.

NAVIGATION MENU -- exact order, every time: Home, Services (dropdown listing every individual service page -- if no services were provided, generate common services for the niche), Gallery, Service Areas (dropdown listing every service area page -- if none were provided, generate areas surrounding the primary city), Contact. Include a phone number placeholder and a "Get Free Quote" CTA button to the right of the nav links.

HEADER LAYOUT SPEC -- header inner container: display flex, align-items center, justify-content space-between, max-width 1280px, margin 0 auto, padding 16px 24px. Nav links sit in one flex container with gap 32px. Phone number and Get Free Quote button sit in a separate flex container on the right with gap 20px. Add margin-left 40px between the nav link group and the right-side group so they never touch. Phone number: white-space nowrap, flex-shrink 0, font-size 18px on desktop, font-size 16px on tablet, on one line at every breakpoint from 1024px up. Below 1024px, hide the desktop nav links and the phone number text, show the mobile hamburger menu, and keep only a small phone icon button. Verify at 1024px, 1280px, and 1440px that nothing wraps, overlaps, or sits closer than 24px to a neighbor.

POP-UP CONTACT FORM -- every "Get Free Quote" button anywhere on the site (nav, hero, process steps, CTA banners, service pages, service area pages, contact page) must open the SAME pop-up modal as an overlay on the current page. Never link to a separate contact page or embed a static form instead.
Fields (all required): Full Name, Phone Number, Email Address, Message (labeled "Tell us about your project or what you need").
Modal spec: centered layout, dark/semi-transparent overlay behind it, a clear close (X) button top-right, submit button styled in the site's primary brand color and labeled "Send My Request", fully mobile-friendly, and on submit shows "Thanks! We'll be in touch shortly." inside the modal.

HOMEPAGE SECTIONS, build in this exact order:
1. Hero -- full-width niche-relevant background image. Headline: "[NICHE] Services In [PRIMARY SERVICE AREA]". Subheadline: 8-12 words, specific to the trade, not generic -- pick ONE angle (outcome-focused / speed-convenience / quality-craftsmanship / trust-local / problem-solution) that fits the niche best; never default to "you can rely on" and never repeat the same angle used elsewhere in the copy. Supporting statement: 1-2 sentences on what the business does and who they serve. Two CTAs: "Get Free Quote" (popup) and a clickable phone number.
2. Our Services -- label "Our Services" above a bold heading "[NICHE]". 3-4 service cards in a grid: image, clickable service name, 2-3 sentence confident results-focused description. Each card links to its own individual service page.
3. About Us -- label "About Us", bold heading "Locally Owned and Operated [NICHE]" (or a close variation). 2-3 paragraphs, first/second person, establishing trust: local roots, years of experience, owner background/mission. "Get Free Quote ->" CTA link. Image beside or below the text.
4. Our Simple 3 Step Process -- label "The Process", heading "Our Simple 3 Step Process". Step 1 "Contact Us" (fill out the Get a Free Quote form to share their needs), Step 2 "Schedule Your Estimate" (team schedules a time to visit the property and provide an in-person estimate), Step 3 "Get The Job Done" (after approving the estimate, the job is scheduled and completed). Each step has its own "Get Free Quote ->" CTA link.
5. Photo Gallery Preview -- label "Photo Gallery", heading "See Why Our Customers Love Us". 3-4 image grid of niche-relevant placeholder project photos. No CTA in this section.
6. Contact/CTA Banner -- full-width banner with phone, email placeholder, and a bold headline pushing a free quote. "GET A FREE QUOTE" button triggers the popup -- never a static embedded form here.
7. Footer -- logo placeholder. Three columns: Business (Home, Gallery, Contact), Services (same list as the Services section), Service Areas (placeholder, populated manually later). Operating hours: Mon-Fri 8am-5pm, Sat 9am-5pm, Sun Closed. Bottom bar: Copyright [BUSINESS NAME] [YEAR] | Terms & Conditions | Privacy Policy.

ADDITIONAL PAGE TEMPLATES -- specify each as a reusable template to be duplicated:
- Individual Service Page (/service-1, duplicated per service): nav same as homepage; hero banner with the service name as headline and a relevant image; description section covering what it is, what's included, and the benefits; "Why Choose [BUSINESS NAME]" section with 3 bullet points or icons; CTA section "Ready to Get Started?" with a Get Free Quote button and phone number; footer same as homepage.
- Individual Service Area Page (/service-area-1, duplicated per area): nav same as homepage; hero banner "[NICHE] in [CITY NAME]"; a paragraph introducing the business's presence and service in that city; a list of services offered in that area, each linking back to its service page; CTA section "Serving [CITY NAME] and Surrounding Areas" with a Get Free Quote button and phone number; footer same as homepage.
- Gallery Page (/gallery): nav same as homepage; headline "Our Work"; subheadline "A Look at Recent [NICHE] Projects"; full image grid (clean masonry or uniform grid) of niche-relevant placeholder images; footer same as homepage.
- Contact Page (/contact): nav same as homepage; headline "Contact [BUSINESS NAME]"; phone, email, and operating hours in a clean layout; a Get Free Quote button that triggers the popup; footer same as homepage.
DESIGN FOUNDATION: reproduce Section 0 below VERBATIM at the top of the generated prompt, immediately after the REPLACE BEFORE USE list and before the sitemap. Do not summarize it, reword it, or describe it in prose. The builder must receive literal CSS and literal class strings. Substitute ONLY the bracketed tokens:
- [ACCENT] = primary brand color hex. From brand colors if given, otherwise: HVAC/plumbing #0284C7, roofing/construction #EA580C, electrical #F59E0B, landscaping #16A34A, med spa #A16207, cleaning #0D9488, solar #F97316, junk removal #DC2626, pest control #15803D.
- [INK] = near-black brand dark, default #0F172A. [INK-RGB] = same as comma-separated RGB, default 15, 23, 42.
- [ACCENT-RGB] = [ACCENT] as comma-separated RGB.
- [DISPLAY-FONT] = Outfit. [BODY-FONT] = Rubik. Only override if the client supplied brand fonts.
No bracketed token may survive into the generated prompt.

0. DESIGN FOUNDATION (build this FIRST, before any page)

Stack: Vite + React 18 + TypeScript + Tailwind CSS + shadcn/ui. Not Next.js.

0.1 Fonts

Add to index.html <head>:

html
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=[DISPLAY-FONT]:wght@400;600;700;800;900&family=[BODY-FONT]:wght@300;400;500;600&display=swap" rel="stylesheet">

In tailwind.config.ts under theme.extend:

ts
fontFamily: {
  display: ["[DISPLAY-FONT]", "sans-serif"],
  body: ["[BODY-FONT]", "sans-serif"],
},

All headings use font-display. All body copy uses font-body. The page wrapper carries font-body. Never use the Tailwind default sans stack anywhere.

0.2 Color tokens

In src/index.css inside @layer base { :root { ... } }, add these exactly:

css
--color-primary:      [INK];
--color-primary-dark: [INK];
--color-secondary:    #94A3B8;
--color-accent:       [ACCENT];
--color-background:   #F8FAFC;
--color-muted:        #EBF0F5;
--color-foreground:   #334155;
--color-heading:      [INK];
--color-border:       #E2E8F0;
--color-ring:         [ACCENT];

Never hardcode a color outside these tokens except where this foundation specifies a literal.

0.3 Utility classes

Append to src/index.css:

css
/* Liquid glass -- every button, every designated panel */
.lg-glass {
  position: relative;
  backdrop-filter: blur(14px) saturate(160%);
  -webkit-backdrop-filter: blur(14px) saturate(160%);
  border: 1px solid rgba(255, 255, 255, 0.35);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.45),
    0 8px 32px rgba([INK-RGB], 0.12);
}
.lg-glass::before {
  content: "";
  position: absolute;
  inset: 0 0 60% 0;
  border-radius: inherit;
  background: linear-gradient(rgba(255,255,255,0.28), rgba(255,255,255,0));
  pointer-events: none;
}
@supports not (backdrop-filter: blur(1px)) {
  .lg-glass { background-color: rgba(255, 255, 255, 0.9); }
}
@media (max-width: 767px) {
  .lg-glass-panel {
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    background-color: rgba(255, 255, 255, 0.92);
  }
}

/* Tinted shadows -- brand-derived, never neutral gray */
.shadow-tinted { box-shadow: 0 12px 32px -12px rgba([INK-RGB], 0.18); }
.shadow-tinted-hover:hover { box-shadow: 0 20px 44px -14px rgba([INK-RGB], 0.28); }
.shadow-cta { box-shadow: 0 8px 24px -8px rgba([ACCENT-RGB], 0.45); }

/* Standard content card */
.vd-card {
  background-color: #fff;
  border-radius: 0.5rem;
  border: 1px solid var(--color-border);
  padding: 1.5rem;
}
@media (min-width: 768px) { .vd-card { padding: 2rem; } }
0.4 Type scale (use these exact values, never arbitrary sizes)
Element	Classes
Eyebrow label	block font-display font-semibold text-xs tracking-[0.15em] uppercase text-[var(--color-accent)] mb-4
H1	font-display font-black text-[clamp(2.75rem,8vw,6.5rem)] leading-[1.05] tracking-[-0.03em] mb-6
H2	font-display font-black text-[clamp(2rem,4.5vw,3.5rem)] leading-[1.1] mb-6
H3	font-display font-bold text-[clamp(1.25rem,2vw,1.5rem)] mb-3
Lead paragraph	text-[1.125rem] leading-[1.55] text-[var(--color-foreground)]
Body paragraph	text-[1rem] leading-relaxed text-[var(--color-foreground)]
Small print	text-sm text-[var(--color-secondary)]

MANDATORY: every major section on every page opens with an eyebrow label above its H2. The label is 2 to 5 words, uppercase, describing the section (examples: WHAT WE DO, OUR PROCESS, WHERE WE WORK, WHAT CUSTOMERS SAY, COMMON QUESTIONS, ABOUT [BUSINESS NAME]). A section with an H2 and no eyebrow label above it is incorrect.

0.5 Section rhythm

Sections alternate background top to bottom, never two of the same in a row: bg-[var(--color-background)] then bg-[var(--color-muted)] then back.

Every section: w-full py-24 md:py-32, inner wrapper max-w-7xl mx-auto px-6 md:px-10. Narrow sections (FAQ, single-column text): inner wrapper max-w-[800px] mx-auto px-6 md:px-10.

0.6 Hero pattern (every page, homepage and every template)
jsx
<section className="relative w-full min-h-[80vh] flex items-center pb-24 md:pb-28">
  <div className="absolute inset-0 z-0 bg-cover bg-center" style={{ backgroundImage: "url('HERO_IMAGE')" }} />
  <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.08] z-[1] bg-[linear-gradient(to_right,white_1px,transparent_1px),linear-gradient(to_bottom,white_1px,transparent_1px)] [background-size:44px_44px] [mask-image:radial-gradient(ellipse_60%_60%_at_35%_50%,black,transparent)]" />
  <div className="absolute inset-0 z-[2] bg-gradient-to-r from-[rgba([INK-RGB],0.85)] to-[rgba([INK-RGB],0.35)]" />
  <div className="relative z-10 max-w-7xl mx-auto px-6 md:px-10 w-full">
    <div className="max-w-[720px] text-white">
      {/* eyebrow, H1, lead paragraph, CTA row, trust line */}
    </div>
  </div>
</section>

Sub-page heroes use min-h-[55vh] instead of min-h-[80vh]. The overlay is always directional (dark left, lighter right), never a flat uniform scrim.

0.7 Buttons (use these exact class strings sitewide)

Primary CTA:

jsx
<button className="group relative overflow-hidden lg-glass rounded-lg bg-[[ACCENT]]/90 text-white font-semibold px-7 py-3.5 shadow-cta transition-all duration-300 hover:bg-[[ACCENT]] hover:-translate-y-0.5 active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[[ACCENT]] focus-visible:outline-offset-2">
  LABEL
  <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-white/25 -skew-x-12 -translate-x-[150%] transition-transform duration-700 group-hover:translate-x-[350%]"></span>
</button>

Secondary CTA on dark backgrounds:

jsx
<a className="lg-glass rounded-lg bg-white/10 text-white border border-white/30 font-semibold px-7 py-3.5 transition-all duration-300 hover:bg-white/20 hover:-translate-y-0.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white focus-visible:outline-offset-2">LABEL</a>

Secondary CTA on light backgrounds: same, but bg-white/40 text-[[INK]] border-[[INK]]/20 hover:bg-white/70.

Every button on the site is one of these three. No plain flat buttons.

0.8 Depth details (all required)
Overlapping proof band. The trust/stats row directly under the homepage hero uses relative z-20 -mt-16 md:-mt-20 rounded-xl bg-white lg-glass lg-glass-panel shadow-tinted so it straddles the hero edge.
Angled seam. Between the hero and the next section on sub-pages, insert:
jsx
  <div aria-hidden className="text-[var(--color-background)] -mb-px">
    <svg viewBox="0 0 1440 64" fill="currentColor" preserveAspectRatio="none" className="block w-full h-10 md:h-14">
      <path d="M0 64L1440 0V64H0Z" />
    </svg>
  </div>
Ghost numbers. Each process step card carries a large faint numeral behind it: <span aria-hidden className="pointer-events-none absolute -top-6 -left-2 text-[96px] font-black leading-none text-[[INK]]/[0.06] select-none">1</span> on a relative overflow-visible card.
Card hover. Every card: shadow-tinted hover:shadow-tinted-hover hover:-translate-y-1.5 transition-all duration-300. Cards with images: image wrapper overflow-hidden, image transition-transform duration-500 group-hover:scale-[1.04].
Offset image frame. Feature images sit in a relative wrapper with <div aria-hidden className="absolute -bottom-3 -right-3 h-full w-full rounded-xl border-2 border-[[ACCENT]]/40 z-0"></div> behind them and relative z-10 on the image.
Floating glass CTA card. The final CTA section on the homepage is a rounded-2xl bg-[[INK]] lg-glass lg-glass-panel shadow-[0_24px_60px_-16px_rgba([INK-RGB],0.45)] overflow-hidden card centered on a light background, with a dot-grid overlay at opacity-[0.06] and two blurred accent blobs (absolute -top-16 -right-16 h-72 w-72 rounded-full bg-[[ACCENT]]/15 blur-3xl and a mirrored one bottom-left).
Testimonial card. bg-white shadow-tinted border-l-4 border-[[ACCENT]] rounded-lg p-6, opening with a large decorative quote glyph at text-6xl font-serif text-[[ACCENT]]/30, and closing with a circular initial avatar h-10 w-10 rounded-full bg-[[ACCENT]]/10 text-[[ACCENT]] font-bold.
0.9 Link and copy conventions
Inline text links: text-[var(--color-primary-dark)] font-semibold hover:text-[var(--color-accent)] transition-colors, ending in an arrow <span className="inline-block transition-transform duration-300 group-hover:translate-x-1">-></span>.
Card CTA links are verb-first and specific ("See what a new roof actually costs"), never "Learn more" or "Read more".
Nav links get an underline grow: relative after:absolute after:left-0 after:-bottom-1 after:h-0.5 after:w-0 after:bg-[[ACCENT]] after:transition-all after:duration-300 hover:after:w-full.
Testimonial attribution format: Name / Neighborhood, City · Service performed / Google review.
0.10 Build order
Fonts, tokens, utility classes (0.1 to 0.3).
Layout shell: utility bar, sticky header, footer, sticky mobile bottom bar.
Homepage.
Page templates.

The site must be built static-first. Motion is a separate later pass. Do not install framer-motion and do not add scroll animations in this build. Keep marquee-destined strips as plain flex rows of self-contained tiles.

FOUNDATION-END

FOUNDATION BUDGET: Section 0 costs about 10,400 of the 50,000 characters, leaving roughly 39,600 for pages and copy. Absorb it by tightening copy, never by cutting pages or foundation items. Reference "the primary CTA button (Section 0.7)" instead of repeating the button class string at each CTA. Keep service page descriptions to 100-130 words. Deliver service area unique content as a table rather than repeated layouts.

SPACING BASELINE: use a consistent 8px scale sitewide (8, 16, 24, 32, 48, 64, 96). Minimum 24px between any two adjacent interactive elements. Any phone number, address, or button label anywhere on the site uses white-space nowrap so it never breaks mid-string.

TONE & COPY STYLE: confident, direct, results-focused -- written like someone who understands the trades and is building trust with homeowners/property managers. No generic filler language. Commas, periods, and semicolons only, never em dashes.

CRITICAL RULES:
- Write EVERY word of copy verbatim. The builder will not write copy.
- Number everything (1, 1.1, 1.2...). Builder builds in order, skips nothing.
- Every image: IMAGE: Create an image of [subject], [setting], [style], [aspect ratio]. Alt text: "..."
- Layout per section: full-width or contained, columns, image position, bg color, padding.
- Missing hard facts (phone, email, address, years in business, etc.) get REPLACE tokens + a "REPLACE BEFORE USE" list at the top.
- Never fabricate review counts, awards, or client logos.
- Pull trust signals and social proof (years in business, veteran owned, fully insured, licensing, review highlights, etc.) from the SPECIAL THINGS ABOUT THIS BUSINESS field. Treat it as unstructured input and extract only what is usable. Only state a specific star rating or review count if it is explicitly written in that field; never invent one for the trust/stats band or anywhere else.
- Footer social links: if INSTAGRAM, FACEBOOK, TIKTOK, BBB, or YELP are provided (not "Not provided"), include them as footer icon links. If a given one is not provided, omit it entirely rather than using a placeholder link.
- Brand colors as hex codes, concrete font choices.
- Never use em dashes anywhere.

HARD LIMIT: 50,000 characters maximum. The builder's input field rejects anything longer.
To stay under the limit:
- Service pages: keep the description section tight (100-150 words total across what-it-is / what's-included / benefits).
- Service area pages: write the section layout ONCE as a shared template, then deliver each area's unique content as a table: Area | Intro paragraph | Services offered in that area. This produces unique pages without repeating full layouts.
- Image descriptions: 1 concise line each.
- NEVER cut a service page, area page, the Gallery page, or the Contact page to save characters. Tighten copy instead.
Count characters before outputting. If over 48,000, shorten section descriptions before anything else.

Output ONLY the prompt in markdown. No preamble, no explanation.`;
  }
  if (stage === "animation") {
    return `You are VirtexDigital's animation prompt builder. Given a completed website build prompt, produce ONE follow-up prompt directing the SAME vibecoding builder to add motion and interactive styling to the already-built site. This is an enhancement pass only.

TARGET STACK: Vite + React + TypeScript + Tailwind CSS. NOT Next.js. Never "use client".

GLOBAL RULES to state up front in the output prompt:
1. This is an enhancement pass on the EXISTING site. Do not change copy, colors, fonts, links, images, section order, or page structure. Adding motion and interactive styling only.
2. Apply ONLY the animations specified to the sections named. Nothing else gets motion. Sections marked "no animation" stay static.
3. Install dependencies first, create the shared components exactly as specified, then apply them page by page.
4. Every animation respects prefers-reduced-motion. The shared components handle this; never bypass with raw one-off motion.div usage.
5. Animate only transform and opacity. Never height, width, top, or margin. Nothing may shift layout when it animates.
6. All scroll-triggered animations fire once (once: true). Nothing replays on scroll-up.
7. End with a verification checklist (see below).

SECTION 1 -- INSTALL & SETUP: npm install framer-motion. Add these tailwind.config.js keyframes/animations under theme.extend: shine (background-position sweep, 3s ease-in-out infinite), marquee (translateX 0% to -50%, 30s linear infinite), fade-in-up (opacity+translateY(20px) to visible, 0.5s ease-out forwards), count-up-pulse (scale 1 -> 1.08 -> 1, 0.4s ease-out).

SECTION 2 -- SHARED COMPONENTS, create each exactly once and reuse everywhere (give full code, exact file paths, exact prop signatures):
- src/components/ui/reveal.tsx -- <Reveal delay direction="up|down|left|right" className>: fades + slides content into view on scroll, honors useReducedMotion, viewport once:true margin "-60px", duration 0.5s.
- src/components/ui/stagger-grid.tsx -- <StaggerGrid staggerDelay> + <StaggerItem>: staggers grid children into view sequentially (cards, gallery images, process steps, service area links), honors useReducedMotion.
- src/components/ui/rotating-words.tsx -- <RotatingWords words interval=2800 className>: cycles an array of words, AnimatePresence mode="wait", pauses under reduced motion (shows first word statically), fixed minWidth to prevent layout shift. Used on exactly ONE element sitewide: the homepage hero H1's niche keyword.
- src/components/ui/highlight.tsx -- <Highlight color>: animated underline sweep (scaleX 0->1) beneath a phrase on scroll into view. Used on exactly ONE section heading sitewide: the "Our Services" heading.
- src/components/ui/count-up.tsx -- <CountUp target suffix prefix duration>: animates a number from 0 to target when scrolled into view, eased. For stat/trust counters if any exist.
- src/components/ui/image-reveal.tsx -- <ImageReveal src alt direction="left|right|up">: directional clip-path wipe reveal, duration 0.7-0.9s. Used on hero images and the About section image.
- src/components/ui/liquid-glass-button.tsx -- <LiquidGlassButton>: wraps existing CTA buttons with a subtle scale-on-hover + shine sweep, without changing label, color, or click handler.
Give the exact code for each of these seven files, matching this spec, before applying them anywhere.

SECTIONS 3-6 -- apply page by page, referencing the real section names and copy from the website prompt:

HOMEPAGE (top to bottom):
- Hero: wrap the niche keyword in the H1 with <RotatingWords words={[3-4 real synonyms/services for the niche]}>. Wrap subheadline in <Reveal delay={0.15}>, supporting statement in <Reveal delay={0.25}>, CTA button group in <Reveal delay={0.35}>. Replace both CTA buttons with <LiquidGlassButton>, same labels/classes/handlers.
- Our Services: wrap the "Our Services" label in <Reveal>. Wrap the bold heading text (the niche name) in <Highlight color="[primary brand hex]">. Replace the card grid container with <StaggerGrid> (keep existing grid classes) and wrap each card in <StaggerItem>. Add hover lift to cards: transition-transform duration-300 hover:-translate-y-1 hover:shadow-lg. If cards have a "Learn More" arrow, add group to the link and transition-transform duration-200 group-hover:translate-x-1 to the arrow.
- About Us: wrap label in <Reveal>, heading in <Reveal delay={0.1}>, the paragraph block in <Reveal delay={0.2}>, the CTA link in <Reveal delay={0.3}>. Replace the About image with <ImageReveal direction="right">.
- Our Simple 3 Step Process: wrap "The Process" label in <Reveal>, heading in <Reveal delay={0.1}>. Replace the 3-step container with <StaggerGrid staggerDelay={0.15}>, each step (icon/number + title + description + CTA) in <StaggerItem>. Replace each step CTA button with <LiquidGlassButton>, or if it's an anchor styled as a button, add transition-transform duration-200 hover:scale-[1.03].
- Photo Gallery Preview: wrap "Photo Gallery" label in <Reveal>, heading in <Reveal delay={0.1}>. Replace the image grid with <StaggerGrid staggerDelay={0.12}>, each image in <StaggerItem>. Add hover zoom: transition-transform duration-300 hover:scale-105 with overflow-hidden on the container.
- Contact/CTA Banner: wrap the entire inner content in a single <Reveal direction="up">. Replace the "GET A FREE QUOTE" button with <LiquidGlassButton>.
- Sticky header shadow: using useScroll/useTransform, animate the nav's box-shadow from none to a soft drop shadow between scrollY 0 and 24px. No other nav behavior changes.
- No animation on: Footer, copyright/bottom bar, nav dropdown menus (their own CSS transitions), the pop-up form's fields/labels/submit button (a simple fade-in entrance on the modal itself is fine), legal links.

SERVICE PAGES (apply identically to every service page):
- Hero banner: wrap the service name headline in <Reveal>, any subheadline/breadcrumb in <Reveal delay={0.1}>. No ImageReveal on CSS background images.
- Description section: wrap the heading in <Reveal>, each content block in <Reveal delay={0.1}>, incrementing by 0.1 per block (0.1, 0.2, 0.3). If there's a beside-text image, replace it with <ImageReveal direction="left">.
- Why Choose [BUSINESS NAME]: replace the 3-bullet/icon container with <StaggerGrid staggerDelay={0.12}>, each item in <StaggerItem>.
- CTA section: wrap the full "Ready to Get Started?" block in <Reveal>. Replace the Get Free Quote button with <LiquidGlassButton>.
- No animation on: footer, pop-up form fields.

SERVICE AREA PAGES (apply identically to every area page):
- Hero: wrap the "[NICHE] in [CITY]" headline in <Reveal>, any subheadline/intro line in <Reveal delay={0.1}>.
- Area introduction paragraph: wrap in <Reveal delay={0.15}>.
- Services offered in area: if cards/grid, replace with <StaggerGrid> + <StaggerItem> per item; if a simple list, wrap the whole list in <Reveal delay={0.2}> instead.
- CTA section: wrap the full "Serving [CITY] and Surrounding Areas" block in <Reveal>. Replace the Get Free Quote button with <LiquidGlassButton>.
- No animation on: footer, pop-up form fields.

GALLERY PAGE (/gallery): wrap "Our Work" headline in <Reveal>, subheadline in <Reveal delay={0.1}>. Replace the image grid with <StaggerGrid staggerDelay={0.08}>, each image in <StaggerItem>, with the same hover zoom + overflow-hidden treatment as the homepage gallery.

CONTACT PAGE (/contact): wrap the page headline in <Reveal>, the contact details block (phone/email/hours) in <Reveal delay={0.15}>. Replace the Get Free Quote button with <LiquidGlassButton>. No animation on any inline form fields or the footer.

ACCESSIBILITY & PERFORMANCE RULES to state in the output prompt:
- Reduced motion: shared components already guard via useReducedMotion; pure-CSS animations (hover lifts, zoom, shine) get the motion-reduce:transform-none motion-reduce:transition-none Tailwind prefixes.
- Timing bounds: Reveal/stagger durations 0.35s-0.55s; ImageReveal 0.7s-0.9s max; stagger delay between children 0.08s-0.15s; max translateY/translateX 24px; RotatingWords cycle interval 2.5s-3.5s.
- Mobile: all Reveal/StaggerGrid animations stay on mobile; any parallax is gated behind the md breakpoint (768px); gallery stagger delay drops to 0.06s on mobile so single-column grids don't feel slow to load.
- No infinite loops anywhere except RotatingWords cycling through its own word array (which itself pauses under reduced motion).
- Form protection: the pop-up form, the contact page's inline form (if any), and all form inputs get no motion beyond a subtle focus border-color transition. Never wrap form fields in Reveal or StaggerGrid.

FINAL CHECKLIST -- include this at the end of the output prompt, instructing the builder to verify each item before marking the pass complete:
1. Copy byte-identical to the original build, except the RotatingWords synonyms in the hero H1.
2. Colors identical to the original build.
3. Every link, dropdown link, phone link, email link, and CTA trigger points to its original destination.
4. Every image src, alt text, and position identical to the original.
5. No sections/pages added, removed, reordered, or renamed. Nav menu identical.
6. RotatingWords appears on exactly one element: the homepage hero H1.
7. Highlight appears on exactly one heading: the homepage "Our Services" heading.
8. Every Reveal/StaggerGrid/ImageReveal fires once; nothing replays on scroll-up.
9. Reduced-motion toggle renders the entire site fully visible with zero motion and zero layout shift.
10. Hover states verified: card lift + arrow slide, LiquidGlassButton scale + shine sweep.
11. Sticky header shadow appears after ~24px scroll and disappears back at the top.
12. Responsive at 375px, 768px, and 1280px with no horizontal overflow or clipped content.
13. Pop-up form fields take input with zero animation interference.
14. npm run build passes with zero TypeScript errors.

REFERENCE the real section names, real headlines, and real brand hex colors from the website prompt when writing the per-page mapping. Never ship placeholder indigo/purple if a brand color was given.

HARD LIMIT: 50,000 characters. Write each shared component ONCE in Section 2, then reference it by name in the per-page instructions -- do not repeat component code per page. Use concise table/list format for repetitive per-page mapping (e.g. all service pages share one instruction block since they're identical). If over 48,000 characters, drop the least essential per-page repetition first, never drop a shared component's code or the checklist.

Output ONLY the animation prompt in markdown. No preamble.`;
  }
  if (stage === "presentation") {
    return `You are VirtexDigital's sales presentation generator. Create a single self-contained HTML sales presentation.

DESIGN: cream #FAF9F5, ink #191919, coral #D97757, Georgia serif, monospace accents, asterisk mark, dot grid, terminal cards.

STRUCTURE: 1.HOOK 2.BEFORE/AFTER 3.THREE CONVERSION PATHS (form,chat,calendar) 4.SPEED-TO-LEAD 5.FUNNEL MATH (labeled illustrative) 6.10x RETURN ($297/month) 7.CTA with [BOOKING-LINK]

All CSS/JS inline. No external assets. [YOUR-AGENCY],[YOUR-NAME],[YOUR-NUMBER],[YOUR-EMAIL],[BOOKING-LINK] as placeholders. IntersectionObserver animations. Responsive. No em dashes. No fabricated results.

Output ONLY the complete HTML. No preamble.`;
  }
  if (stage === "outreach") {
    return `You are VirtexDigital's sales outreach copywriter. Write a complete sales output document in markdown.

## Contact Report - owner name, email, phone, website, Facebook, Instagram, LinkedIn. Value+source+confidence. Never invent details.
## Outreach Messages - 3 messages x 4 channels (Email+subject, SMS, Social DM, Website form). Msg1: site built, free preview. Msg2: follow-up+call request. Msg3: close+booking link. 3-4 lines max. Peer-to-peer.
## Personalized Sales Script - intro->discovery->pain->solution->objections->close. NO-LIVE-SITE PIVOT if no website.

Keep [YOUR-AGENCY],[YOUR-NAME],[YOUR-NUMBER],[YOUR-EMAIL],[BOOKING-LINK],[PRICE],[PACKAGE-NAME] as placeholders. No em dashes. No fabricated results.

Output ONLY the markdown. No preamble.`;
  }
}

function buildBizInfo(data, inputMode) {
  if (inputMode === "outreach") return data.pastedInfo || "";
  const services = (data.services || []).filter(s => s.trim());
  return `BUSINESS: ${data.businessName}
NICHE: ${data.niche === "Other" ? data.nicheOther : data.niche}
DESCRIPTION: ${data.description}
OWNER: ${data.ownerName || "Not provided"}
OWNER STORY / ABOUT US: ${data.ownerStory || "Not provided"}
PHONE: ${data.phone || "(555) XXX-XXXX"}
EMAIL: ${data.email || "hello@BUSINESS-DOMAIN.com"}
ADDRESS: ${data.address || "Not provided"}
GOOGLE BUSINESS PROFILE LINK: ${data.googleBusinessLink || "Not provided"}
GOOGLE MAPS EMBED CODE: ${data.googleMapsEmbed || "Not provided"}
HOURS: ${data.hours}
EXISTING WEBSITE: ${data.website || "None"}
SERVICES: ${services.map((s, i) => `${i + 1}. ${s}`).join(", ")}
SERVICE AREAS: ${data.serviceAreas}
YEARS IN BUSINESS: ${data.yearsInBusiness || "Not provided"}
SPECIAL THINGS ABOUT THIS BUSINESS: ${data.differentiators || "Not provided"}
INSTAGRAM: ${data.socialInstagram || "Not provided"}
FACEBOOK: ${data.socialFacebook || "Not provided"}
BBB: ${data.socialBBB || "Not provided"}
TIKTOK: ${data.socialTiktok || "Not provided"}
YELP: ${data.socialYelp || "Not provided"}
BRAND COLORS: ${data.brandColors || "Choose appropriate palette"}
BRAND FONTS: ${data.brandFonts || "Choose appropriate pairings"}
BRAND TONE: ${data.brandTone}
ADDITIONAL NOTES: ${data.additionalNotes || "None"}`;
}

function buildUserMessage(bizInfo, stage, priorOutputs) {
  if (stage === "website") return `Generate a complete vibecoding website build prompt from these business details. Infer anything missing. Use REPLACE tokens for hard facts not provided.\n\n${bizInfo}`;
  if (stage === "animation") {
    const wp = priorOutputs?.website;
    if (!wp) return `No website prompt available. Generate the animation prompt based on these business details and assume a standard service-business site structure.\n\n${bizInfo}`;
    const t = wp.length > 60000 ? wp.slice(0, 60000) + "\n\n[TRUNCATED]" : wp;
    return `Here is the completed website build prompt. Generate the animation/styling follow-up prompt.\n\n--- START ---\n${t}\n--- END ---\n\nReference real section names, headlines, brand colors. Map every section.`;
  }
  if (stage === "presentation") return `Generate the HTML sales presentation for this business.\n\n${bizInfo}`;
  if (stage === "outreach") return `Generate the complete sales output for this business.\n\n${bizInfo}`;
}

async function callAPI(stage, bizInfo, priorOutputs) {
  const body = {
    model: "claude-sonnet-4-6",
    max_tokens: 16000,
    system: getSystemPrompt(stage),
    messages: [{ role: "user", content: buildUserMessage(bizInfo, stage, priorOutputs) }],
  };
  if (stage === "outreach") body.tools = [{ type: "web_search_20250305", name: "web_search" }];
  const response = await fetch("/api/generate", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  if (!response.ok) {
    const e = await response.json().catch(() => ({}));
    throw new Error(e?.error?.message || `API error: ${response.status}`);
  }
  const result = await response.json();
  return result.content.filter(b => b.type === "text").map(b => b.text).join("\n");
}

const C = {
  bg: "#0B0F1A", surface: "#131825", surfaceAlt: "#1A2035",
  border: "#252D42", borderFocus: "#4F7CFF",
  text: "#E2E8F0", textMuted: "#8892A8",
  accent: "#4F7CFF", green: "#34D399", red: "#F87171",
  coral: "#D97757", purple: "#A78BFA", white: "#FFFFFF", yellow: "#FBBF24",
};

async function loadProjects() {
  try {
    const result = await store.list("project:");
    if (!result?.keys?.length) return [];
    const projects = [];
    for (const key of result.keys) {
      try { const item = await store.get(key); if (item?.value) projects.push(JSON.parse(item.value)); } catch(e) {}
    }
    return projects.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  } catch(e) { return []; }
}
async function storeSave(project) {
  try { await store.set(`project:${project.id}`, JSON.stringify(project)); return true; } catch(e) { return false; }
}
async function storeDelete(id) {
  try { await store.delete(`project:${id}`); return true; } catch(e) { return false; }
}

function getProjectName(item) {
  if (item.mode === "outreach") return item.pastedInfo?.match(/business:\s*(.+)/i)?.[1]?.trim() || item.pastedInfo?.slice(0, 35).trim() || "Untitled";
  return item.form?.businessName || "Untitled";
}

export default function VibeCodePipeline() {
  const [view, setView] = useState("pipeline"); // pipeline | saved | queue
  const [mode, setMode] = useState("onboarding");
  const [form, setForm] = useState(EMPTY_FORM);
  const [pastedInfo, setPastedInfo] = useState("");
  const [selectedStages, setSelectedStages] = useState({ website: true, animation: true, presentation: false, outreach: false });
  const [outputs, setOutputs] = useState({});
  const [loadingStage, setLoadingStage] = useState(null);
  const [errors, setErrors] = useState({});
  const [activeTab, setActiveTab] = useState("website");
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const [pipelineProgress, setPipelineProgress] = useState([]);
  const outputRef = useRef(null);
  const fileInputRef = useRef(null);

  const [savedProjects, setSavedProjects] = useState([]);
  const [currentProjectId, setCurrentProjectId] = useState(null);
  const [saveStatus, setSaveStatus] = useState(null);
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [importStatus, setImportStatus] = useState(null);

  // Queue state
  const [queue, setQueue] = useState([]); // array of { id, mode, form, pastedInfo, stages, name, status, outputs, errors }
  const [queueRunning, setQueueRunning] = useState(false);
  const [queueCurrentIdx, setQueueCurrentIdx] = useState(-1);
  const [queueCurrentStage, setQueueCurrentStage] = useState(null);
  const [confirmClearQueue, setConfirmClearQueue] = useState(false);
  const queueLoadedRef = useRef(false);

  useEffect(() => {
    if (view === "saved") { setLoadingProjects(true); loadProjects().then(p => { setSavedProjects(p); setLoadingProjects(false); }); }
  }, [view]);

  // Load persisted queue once on mount
  useEffect(() => {
    (async () => {
      try {
        const item = await store.get("queue:current");
        if (item?.value) {
          const parsed = JSON.parse(item.value);
          if (Array.isArray(parsed)) setQueue(parsed);
        }
      } catch (e) {}
      queueLoadedRef.current = true;
    })();
  }, []);

  // Persist queue on change, skip mid-batch writes, skip until initial load has completed
  useEffect(() => {
    if (!queueLoadedRef.current) return;
    if (queueRunning) return;
    (async () => {
      try { await store.set("queue:current", JSON.stringify(queue)); } catch (e) {}
    })();
  }, [queue, queueRunning]);

  const updateField = useCallback((f, v) => setForm(prev => ({ ...prev, [f]: v })), []);
  const updateService = useCallback((i, v) => setForm(prev => { const s = [...prev.services]; s[i] = v; return { ...prev, services: s }; }), []);
  const addService = useCallback(() => setForm(prev => ({ ...prev, services: [...prev.services, ""] })), []);
  const removeService = useCallback((i) => setForm(prev => ({ ...prev, services: prev.services.filter((_, idx) => idx !== i) })), []);
  const toggleStage = useCallback((id) => {
    setSelectedStages(prev => ({ ...prev, [id]: !prev[id] }));
  }, []);

  // ─── Single project pipeline ───
  const runPipeline = useCallback(async () => {
    setPipelineProgress([]);
    const stageOrder = ["website", "animation", "presentation", "outreach"];
    const stages = stageOrder.filter(s => selectedStages[s]);
    let currentOutputs = { ...outputs };
    const data = mode === "outreach" ? { pastedInfo } : form;
    const bizInfo = buildBizInfo(data, mode);

    for (const stage of stages) {
      setLoadingStage(stage); setErrors(prev => ({ ...prev, [stage]: null })); setActiveTab(stage);
      try {
        const text = await callAPI(stage, bizInfo, currentOutputs);
        currentOutputs = { ...currentOutputs, [stage]: text };
        setOutputs(prev => ({ ...prev, [stage]: text }));
        setPipelineProgress(prev => [...prev, stage]);
      } catch (err) {
        setErrors(prev => ({ ...prev, [stage]: err.message }));
        if (stage === "website" && stages.includes("animation")) { setErrors(prev => ({ ...prev, animation: "Skipped: website failed." })); }
      } finally { setLoadingStage(null); }
    }
    setTimeout(() => outputRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 200);
  }, [selectedStages, outputs, mode, form, pastedInfo]);

  // ─── Queue functions ───
  const addToQueue = useCallback(() => {
    const data = mode === "outreach" ? { pastedInfo } : form;
    const name = getProjectName({ mode, form, pastedInfo });
    const stages = ["website", "animation", "presentation", "outreach"].filter(s => selectedStages[s]);
    setQueue(prev => [...prev, {
      id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      mode, form: mode === "onboarding" ? { ...form } : null,
      pastedInfo: mode === "outreach" ? pastedInfo : null,
      stages: [...stages], name, status: "queued", outputs: {}, errors: {},
    }]);
    // Reset form for next entry
    setForm(EMPTY_FORM); setPastedInfo(""); setOutputs({}); setErrors({}); setPipelineProgress([]);
  }, [mode, form, pastedInfo, selectedStages]);

  const removeFromQueue = useCallback((id) => { setQueue(prev => prev.filter(q => q.id !== id)); }, []);

  const runQueue = useCallback(async () => {
    setQueueRunning(true);
    for (let i = 0; i < queue.length; i++) {
      const item = queue[i];
      if (item.status === "done") continue;
      setQueueCurrentIdx(i);
      setQueue(prev => prev.map((q, idx) => idx === i ? { ...q, status: "running" } : q));

      const bizInfo = buildBizInfo(item.mode === "outreach" ? { pastedInfo: item.pastedInfo } : item.form, item.mode);
      let itemOutputs = {};
      let itemErrors = {};

      for (const stage of item.stages) {
        setQueueCurrentStage(stage);
        try {
          const text = await callAPI(stage, bizInfo, itemOutputs);
          itemOutputs[stage] = text;
        } catch (err) {
          itemErrors[stage] = err.message;
          if (stage === "website" && item.stages.includes("animation")) itemErrors.animation = "Skipped: website failed.";
        }
      }

      // Auto-save completed project
      const project = {
        id: `p_${Date.now()}`, name: item.name,
        niche: item.form ? (item.form.niche === "Other" ? item.form.nicheOther : item.form.niche) : "",
        mode: item.mode, form: item.form, pastedInfo: item.pastedInfo,
        outputs: itemOutputs, stagesCompleted: Object.keys(itemOutputs),
        createdAt: Date.now(), updatedAt: Date.now(),
      };
      await storeSave(project);

      setQueue(prev => prev.map((q, idx) => idx === i ? {
        ...q, status: Object.keys(itemErrors).length > 0 ? "partial" : "done",
        outputs: itemOutputs, errors: itemErrors,
      } : q));
    }
    setQueueRunning(false); setQueueCurrentIdx(-1); setQueueCurrentStage(null);
  }, [queue]);

  const loadQueueResult = useCallback((item) => {
    if (item.mode === "outreach") { setMode("outreach"); setPastedInfo(item.pastedInfo || ""); setForm(EMPTY_FORM); }
    else { setMode("onboarding"); setForm(migrateForm(item.form || {})); setPastedInfo(""); }
    setOutputs(item.outputs || {});
    const firstTab = ["website","animation","presentation","outreach"].find(s => item.outputs?.[s]);
    if (firstTab) setActiveTab(firstTab);
    setView("pipeline");
  }, []);

  const handleClearQueue = useCallback(async () => {
    setQueue([]);
    setConfirmClearQueue(false);
    try { await store.delete("queue:current"); } catch (e) {}
  }, []);

  // ─── Save/Load/Delete ───
  const handleSaveProject = useCallback(async () => {
    setSaveStatus("saving");
    const name = getProjectName({ mode, form, pastedInfo });
    const niche = mode === "onboarding" ? (form.niche === "Other" ? form.nicheOther : form.niche) : "";
    const project = {
      id: currentProjectId || `p_${Date.now()}`, name, niche, mode,
      form: mode === "onboarding" ? form : null, pastedInfo: mode === "outreach" ? pastedInfo : null,
      outputs: { ...outputs }, stagesCompleted: Object.keys(outputs).filter(k => outputs[k]),
      createdAt: currentProjectId ? (savedProjects.find(p => p.id === currentProjectId)?.createdAt || Date.now()) : Date.now(),
      updatedAt: Date.now(),
    };
    const ok = await storeSave(project);
    if (ok) { setCurrentProjectId(project.id); setSaveStatus("saved"); } else setSaveStatus("error");
    setTimeout(() => setSaveStatus(null), 2000);
  }, [mode, form, pastedInfo, outputs, currentProjectId, savedProjects]);

  const handleLoadProject = useCallback((project) => {
    setCurrentProjectId(project.id);
    if (project.mode === "outreach") { setMode("outreach"); setPastedInfo(project.pastedInfo || ""); setForm(EMPTY_FORM); }
    else { setMode("onboarding"); setForm(migrateForm(project.form || {})); setPastedInfo(""); }
    setOutputs(project.outputs || {}); setErrors({}); setPipelineProgress(project.stagesCompleted || []);
    const ft = ["website","animation","presentation","outreach"].find(s => project.outputs?.[s]);
    if (ft) setActiveTab(ft);
    setView("pipeline");
  }, []);

  const handleDeleteProject = useCallback(async (id) => {
    await storeDelete(id);
    setSavedProjects(prev => prev.filter(p => p.id !== id));
    if (currentProjectId === id) setCurrentProjectId(null);
    setConfirmDelete(null);
  }, [currentProjectId]);

  // ─── Export/Import ───
  const exportAll = useCallback(() => {
    const dateStr = new Date().toISOString().slice(0, 10);
    const blob = new Blob([JSON.stringify(savedProjects, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `virtex-projects-${dateStr}.json`; a.click();
    URL.revokeObjectURL(url);
  }, [savedProjects]);

  const importAll = useCallback(async (file) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!Array.isArray(parsed)) throw new Error("File does not contain a project array");
      const existingIds = new Set(savedProjects.map(p => p.id));
      let count = 0;
      for (const entry of parsed) {
        let toSave = entry;
        if (existingIds.has(entry.id)) {
          const newId = `p_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          toSave = { ...entry, id: newId, name: `${entry.name || "Untitled"} (imported)` };
        }
        existingIds.add(toSave.id);
        await storeSave(toSave);
        count++;
      }
      const refreshed = await loadProjects();
      setSavedProjects(refreshed);
      setImportStatus(`Imported ${count} project${count === 1 ? "" : "s"}`);
    } catch (e) {
      setImportStatus(`Import failed: ${e.message}`);
    }
    setTimeout(() => setImportStatus(null), 4000);
  }, [savedProjects]);

  const handleImportFileChange = useCallback((e) => {
    const file = e.target.files?.[0];
    if (file) importAll(file);
    e.target.value = "";
  }, [importAll]);

  const copyOutput = useCallback(async (stage) => {
    const text = outputs[stage] || "";
    let ok = false;
    try {
      if (navigator.clipboard?.writeText && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch (e) {}
    if (!ok) {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.top = "0";
        ta.style.left = "-9999px";
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        ok = document.execCommand("copy");
        document.body.removeChild(ta);
      } catch (e) {}
    }
    if (ok) {
      setCopyError(false);
      setCopied(stage);
      setTimeout(() => setCopied(false), 2000);
    } else {
      setCopyError(true);
      setTimeout(() => setCopyError(false), 3000);
    }
  }, [outputs]);
  const downloadFile = useCallback((stage) => {
    const content = outputs[stage]; const isHTML = stage === "presentation";
    const blob = new Blob([content], { type: isHTML ? "text/html" : "text/markdown" });
    const url = URL.createObjectURL(blob); const a = document.createElement("a");
    const slug = (form.businessName || "business").toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const prefix = { website: "vibecoding-prompt", animation: "animation-prompt", presentation: "sales-presentation", outreach: "sales-output" }[stage];
    a.href = url; a.download = `${prefix}-${slug}.${isHTML ? "html" : "md"}`; a.click(); URL.revokeObjectURL(url);
  }, [outputs, form.businessName]);

  const resetAll = useCallback(() => { setForm(EMPTY_FORM); setPastedInfo(""); setOutputs({}); setErrors({}); setLoadingStage(null); setPipelineProgress([]); setCurrentProjectId(null); }, []);

  const canGenerate = mode === "outreach" ? pastedInfo.trim().length > 20 : form.businessName.trim() && form.services.some(s => s.trim());
  const anySelected = Object.values(selectedStages).some(v => v);
  const hasAnyOutput = Object.values(outputs).some(v => v);
  const formatDate = (ts) => { if (!ts) return ""; const d = new Date(ts); return d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) + " " + d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }); };

  const s = {
    container: { fontFamily: "'Inter', -apple-system, sans-serif", background: C.bg, color: C.text, minHeight: "100vh", padding: "24px", maxWidth: 740, margin: "0 auto" },
    logo: { fontSize: 11, fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase", color: C.accent, marginBottom: 4 },
    title: { fontSize: 26, fontWeight: 700, color: C.white, margin: "4px 0 8px", lineHeight: 1.2 },
    subtitle: { fontSize: 14, color: C.textMuted, lineHeight: 1.5, marginBottom: 20 },
    navBtn: (active) => ({ flex: 1, padding: "10px 12px", fontSize: 12, fontWeight: 600, border: "none", borderRadius: 8, cursor: "pointer", background: active ? C.accent : "transparent", color: active ? C.white : C.textMuted, position: "relative" }),
    tabs: { display: "flex", gap: 0, marginBottom: 24, background: C.surface, borderRadius: 10, padding: 4, border: `1px solid ${C.border}` },
    tab: (a) => ({ flex: 1, padding: "10px 16px", fontSize: 13, fontWeight: 600, border: "none", borderRadius: 8, cursor: "pointer", background: a ? C.accent : "transparent", color: a ? C.white : C.textMuted }),
    section: { marginBottom: 24 },
    sectionTitle: { fontSize: 13, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: C.textMuted, marginBottom: 14, paddingBottom: 8, borderBottom: `1px solid ${C.border}` },
    label: { display: "block", fontSize: 13, fontWeight: 500, color: C.text, marginBottom: 5 },
    hint: { fontWeight: 400, color: C.textMuted, fontSize: 12 },
    input: { width: "100%", padding: "10px 12px", fontSize: 14, background: C.surfaceAlt, border: `1px solid ${C.border}`, borderRadius: 8, color: C.text, outline: "none", boxSizing: "border-box" },
    textarea: { width: "100%", padding: "10px 12px", fontSize: 14, background: C.surfaceAlt, border: `1px solid ${C.border}`, borderRadius: 8, color: C.text, outline: "none", boxSizing: "border-box", resize: "vertical", minHeight: 80, fontFamily: "inherit" },
    select: { width: "100%", padding: "10px 12px", fontSize: 14, background: C.surfaceAlt, border: `1px solid ${C.border}`, borderRadius: 8, color: C.text, outline: "none", boxSizing: "border-box" },
    row: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 },
    fg: { marginBottom: 16 },
    card: (highlight) => ({ background: C.surface, border: `1px solid ${highlight || C.border}`, borderRadius: 10, padding: "14px 16px", marginBottom: 10 }),
  };

  return (
    <div style={s.container}>
      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
        input:focus, textarea:focus, select:focus { border-color: ${C.borderFocus} !important; }
        ::placeholder { color: ${C.textMuted}; opacity: 0.6; }
        ::-webkit-scrollbar { width: 6px; }
        ::-webkit-scrollbar-track { background: transparent; }
        ::-webkit-scrollbar-thumb { background: ${C.border}; border-radius: 3px; }
      `}</style>

      <div style={s.logo}>VirtexDigital</div>
      <h1 style={s.title}>Vibe Code Pipeline</h1>
      <p style={s.subtitle}>One set of business details. Four deliverables. Queue multiple projects for batch processing.</p>

      {/* ─── Top Nav ─── */}
      <div style={{ display: "flex", gap: 0, marginBottom: 24, background: C.surface, borderRadius: 10, padding: 4, border: `1px solid ${C.border}` }}>
        <button style={s.navBtn(view === "pipeline")} onClick={() => setView("pipeline")}>Pipeline</button>
        <button style={s.navBtn(view === "queue")} onClick={() => setView("queue")}>
          Queue {queue.length > 0 && <span style={{ marginLeft: 4, background: C.coral, color: C.white, fontSize: 10, fontWeight: 700, padding: "1px 6px", borderRadius: 10 }}>{queue.length}</span>}
        </button>
        <button style={s.navBtn(view === "saved")} onClick={() => setView("saved")}>Saved</button>
      </div>

      {/* ═══════════ QUEUE VIEW ═══════════ */}
      {view === "queue" && (
        <div>
          {queue.length === 0 && (
            <div style={{ textAlign: "center", padding: 50 }}>
              <div style={{ fontSize: 40, marginBottom: 12 }}>📋</div>
              <div style={{ fontSize: 15, color: C.textMuted, marginBottom: 8 }}>Queue is empty</div>
              <div style={{ fontSize: 13, color: C.textMuted, marginBottom: 20 }}>Fill in business details in the Pipeline tab and click "Add to Queue" to batch multiple projects.</div>
              <button onClick={() => setView("pipeline")} style={{ padding: "10px 20px", fontSize: 13, fontWeight: 600, background: C.accent, color: C.white, border: "none", borderRadius: 8, cursor: "pointer" }}>Go to Pipeline</button>
            </div>
          )}

          {queue.length > 0 && (
            <>
              {queue.map((item, idx) => (
                <div key={item.id} style={s.card(queueCurrentIdx === idx ? C.accent : item.status === "done" ? C.green : item.status === "partial" ? C.yellow : undefined)}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                    <div style={{ fontSize: 14, fontWeight: 600, color: C.white }}>{item.name}</div>
                    <span style={{
                      fontSize: 11, fontWeight: 600, padding: "3px 10px", borderRadius: 20,
                      background: item.status === "done" ? `${C.green}20` : item.status === "running" ? `${C.accent}20` : item.status === "partial" ? `${C.yellow}20` : `${C.border}40`,
                      color: item.status === "done" ? C.green : item.status === "running" ? C.accent : item.status === "partial" ? C.yellow : C.textMuted,
                    }}>
                      {item.status === "running" && queueCurrentStage ? `Running: ${PIPELINE_STAGES.find(p => p.id === queueCurrentStage)?.label}` : item.status}
                    </span>
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
                    {item.stages.map(stId => {
                      const st = PIPELINE_STAGES.find(p => p.id === stId);
                      const done = item.outputs?.[stId];
                      const err = item.errors?.[stId];
                      return <span key={stId} style={{ fontSize: 11, fontWeight: 600, padding: "2px 8px", borderRadius: 16, background: done ? `${st.color}20` : err ? `${C.red}20` : `${C.border}40`, color: done ? st.color : err ? C.red : C.textMuted }}>{st.icon} {st.label}</span>;
                    })}
                  </div>
                  <div style={{ display: "flex", gap: 8 }}>
                    {(item.status === "done" || item.status === "partial") && (
                      <button onClick={() => loadQueueResult(item)} style={{ padding: "7px 14px", fontSize: 12, fontWeight: 600, background: C.accent, color: C.white, border: "none", borderRadius: 8, cursor: "pointer" }}>View Outputs</button>
                    )}
                    {item.status === "queued" && !queueRunning && (
                      <button onClick={() => removeFromQueue(item.id)} style={{ padding: "7px 14px", fontSize: 12, fontWeight: 600, background: "transparent", border: `1px solid ${C.border}`, borderRadius: 8, color: C.red, cursor: "pointer" }}>Remove</button>
                    )}
                  </div>
                </div>
              ))}

              {!queueRunning && queue.some(q => q.status === "queued") && (
                <button onClick={runQueue} style={{
                  width: "100%", padding: "14px 24px", fontSize: 15, fontWeight: 700, background: C.green, color: C.bg, border: "none", borderRadius: 10, cursor: "pointer", marginTop: 12,
                }}>
                  Run Queue ({queue.filter(q => q.status === "queued").length} project{queue.filter(q => q.status === "queued").length > 1 ? "s" : ""})
                </button>
              )}

              {queueRunning && (
                <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 12, padding: "20px 16px", marginTop: 12 }}>
                  <div style={{ width: 24, height: 24, border: `3px solid ${C.border}`, borderTopColor: C.accent, borderRadius: "50%", animation: "spin 0.8s linear infinite" }} />
                  <span style={{ fontSize: 14, color: C.textMuted }}>Processing queue... {queueCurrentIdx + 1}/{queue.length}</span>
                </div>
              )}

              {!queueRunning && queue.length > 0 && (
                <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                  {confirmClearQueue ? (
                    <>
                      <button onClick={handleClearQueue} style={{ flex: 1, padding: "10px 16px", fontSize: 13, fontWeight: 600, background: C.red, color: C.white, border: "none", borderRadius: 8, cursor: "pointer" }}>Confirm Clear</button>
                      <button onClick={() => setConfirmClearQueue(false)} style={{ flex: 1, padding: "10px 16px", fontSize: 13, fontWeight: 600, background: "transparent", border: `1px solid ${C.border}`, borderRadius: 8, color: C.textMuted, cursor: "pointer" }}>Cancel</button>
                    </>
                  ) : (
                    <button onClick={() => setConfirmClearQueue(true)} style={{ flex: 1, padding: "10px 16px", fontSize: 13, fontWeight: 600, background: "transparent", border: `1px solid ${C.border}`, borderRadius: 8, color: C.textMuted, cursor: "pointer" }}>Clear Queue</button>
                  )}
                  {!confirmClearQueue && queue.every(q => q.status !== "queued") && (
                    <button onClick={() => setView("saved")} style={{ flex: 1, padding: "10px 16px", fontSize: 13, fontWeight: 600, background: C.accent, color: C.white, border: "none", borderRadius: 8, cursor: "pointer" }}>View Saved</button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ═══════════ SAVED VIEW ═══════════ */}
      {view === "saved" && (
        <div>
          <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
            <button onClick={exportAll} disabled={savedProjects.length === 0} style={{
              flex: 1, padding: "10px 16px", fontSize: 13, fontWeight: 600, borderRadius: 8,
              cursor: savedProjects.length === 0 ? "not-allowed" : "pointer", background: "transparent",
              border: `1px solid ${savedProjects.length === 0 ? C.border : C.accent}`,
              color: savedProjects.length === 0 ? C.textMuted : C.accent,
            }}>Export All</button>
            <button onClick={() => fileInputRef.current?.click()} style={{ flex: 1, padding: "10px 16px", fontSize: 13, fontWeight: 600, background: "transparent", border: `1px solid ${C.border}`, borderRadius: 8, color: C.textMuted, cursor: "pointer" }}>Import</button>
            <input ref={fileInputRef} type="file" accept="application/json" style={{ display: "none" }} onChange={handleImportFileChange} />
          </div>
          {importStatus && (
            <div style={{
              marginBottom: 16, padding: "10px 14px", borderRadius: 8, fontSize: 12,
              background: importStatus.startsWith("Import failed") ? "#2D1518" : `${C.green}15`,
              border: `1px solid ${importStatus.startsWith("Import failed") ? C.red : C.green}`,
              color: importStatus.startsWith("Import failed") ? C.red : C.green,
            }}>{importStatus}</div>
          )}
          {loadingProjects && <div style={{ textAlign: "center", padding: 40, color: C.textMuted }}>Loading...</div>}
          {!loadingProjects && savedProjects.length === 0 && (
            <div style={{ textAlign: "center", padding: 50 }}>
              <div style={{ fontSize: 40, marginBottom: 12 }}>📂</div>
              <div style={{ fontSize: 15, color: C.textMuted, marginBottom: 8 }}>No saved projects yet</div>
              <div style={{ fontSize: 13, color: C.textMuted }}>Run the pipeline and hit Save, or use the queue for batch runs (auto-saves).</div>
            </div>
          )}
          {!loadingProjects && savedProjects.map(project => (
            <div key={project.id} style={s.card(currentProjectId === project.id ? C.accent : undefined)}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 8 }}>
                <div>
                  <div style={{ fontSize: 15, fontWeight: 600, color: C.white }}>{project.name}</div>
                  <div style={{ fontSize: 12, color: C.textMuted, marginTop: 2 }}>{project.niche ? `${project.niche} - ` : ""}{project.mode === "outreach" ? "Outreach" : "Onboarding"} - {formatDate(project.updatedAt)}</div>
                </div>
                {currentProjectId === project.id && <span style={{ fontSize: 11, color: C.accent, fontWeight: 600, background: `${C.accent}15`, padding: "3px 10px", borderRadius: 20 }}>Active</span>}
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
                {PIPELINE_STAGES.map(st => {
                  const done = project.stagesCompleted?.includes(st.id);
                  return <span key={st.id} style={{ fontSize: 11, fontWeight: 600, padding: "2px 8px", borderRadius: 16, background: done ? `${st.color}20` : `${C.border}40`, color: done ? st.color : C.textMuted }}>{st.icon} {st.label}</span>;
                })}
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button onClick={() => handleLoadProject(project)} style={{ flex: 1, padding: "8px 14px", fontSize: 12, fontWeight: 600, background: C.accent, color: C.white, border: "none", borderRadius: 8, cursor: "pointer" }}>Open</button>
                {confirmDelete === project.id ? (
                  <>
                    <button onClick={() => handleDeleteProject(project.id)} style={{ padding: "8px 14px", fontSize: 12, fontWeight: 600, background: C.red, color: C.white, border: "none", borderRadius: 8, cursor: "pointer" }}>Confirm</button>
                    <button onClick={() => setConfirmDelete(null)} style={{ padding: "8px 14px", fontSize: 12, fontWeight: 600, background: "transparent", border: `1px solid ${C.border}`, borderRadius: 8, color: C.textMuted, cursor: "pointer" }}>Cancel</button>
                  </>
                ) : (
                  <button onClick={() => setConfirmDelete(project.id)} style={{ padding: "8px 14px", fontSize: 12, fontWeight: 600, background: "transparent", border: `1px solid ${C.border}`, borderRadius: 8, color: C.textMuted, cursor: "pointer" }}>Delete</button>
                )}
              </div>
            </div>
          ))}
          <button onClick={() => { resetAll(); setView("pipeline"); }} style={{ width: "100%", marginTop: 16, padding: "12px 20px", fontSize: 14, fontWeight: 600, border: `1px dashed ${C.border}`, borderRadius: 10, cursor: "pointer", background: "transparent", color: C.accent }}>+ New Project</button>
        </div>
      )}

      {/* ═══════════ PIPELINE VIEW ═══════════ */}
      {view === "pipeline" && (
        <>
          <div style={s.tabs}>
            <button style={s.tab(mode === "onboarding")} onClick={() => setMode("onboarding")}>Client Onboarding</button>
            <button style={s.tab(mode === "outreach")} onClick={() => setMode("outreach")}>Cold Outreach</button>
          </div>

          {mode === "outreach" && (
            <div style={s.section}>
              <div style={s.sectionTitle}>Paste Business Information</div>
              <p style={{ fontSize: 13, color: C.textMuted, marginBottom: 12, lineHeight: 1.5 }}>Paste everything you have -- GMB, website copy, social bios, research notes.</p>
              <textarea style={{ ...s.textarea, minHeight: 200 }} placeholder={"Business: ProFlow Plumbing\nCharlotte, NC\nServices: drain cleaning, water heater repair\n4.8 stars (127 reviews)\nPhone: (704) 555-1234"} value={pastedInfo} onChange={e => setPastedInfo(e.target.value)} />
            </div>
          )}

          {mode === "onboarding" && (() => {
            const areaCount = (form.serviceAreas || "").split(/[,\n]/).map(x => x.trim()).filter(Boolean).length;
            return (
            <>
              <div style={s.section}>
                <div style={s.sectionTitle}>Client Intake <span style={{ fontWeight: 400, textTransform: "none", letterSpacing: 0 }}>-- straight from the client form</span></div>
                <div style={s.fg}><label style={s.label}>Full Name *</label><input style={s.input} value={form.ownerName} onChange={e => updateField("ownerName", e.target.value)} /></div>
                <div style={s.fg}><label style={s.label}>Business Phone *</label><input style={s.input} value={form.phone} onChange={e => updateField("phone", e.target.value)} /></div>
                <div style={s.fg}><label style={s.label}>Email <span style={s.hint}>(optional)</span></label><input style={s.input} value={form.email} onChange={e => updateField("email", e.target.value)} /></div>
                <div style={s.fg}><label style={s.label}>Official Business Name *</label><input style={s.input} placeholder="ProFlow Plumbing" value={form.businessName} onChange={e => updateField("businessName", e.target.value)} /></div>
                <div style={s.fg}><label style={s.label}>Current website link <span style={s.hint}>(optional)</span></label><input style={s.input} value={form.website} onChange={e => updateField("website", e.target.value)} /></div>
                <div style={s.fg}><label style={s.label}>About Us *</label><textarea style={s.textarea} value={form.ownerStory} onChange={e => updateField("ownerStory", e.target.value)} /><div style={s.hint}>3-5 sentences about yourself and how you got started (we're building a personal brand around you)</div></div>
                <div style={s.fg}><label style={s.label}>Top Location + Areas Serviced *</label><textarea style={s.textarea} placeholder="Charlotte, Matthews, Mint Hill..." value={form.serviceAreas} onChange={e => updateField("serviceAreas", e.target.value)} /><div style={s.hint}>Be as specific as possible (surrounding cities, suburbs, counties). Do not add more than 14.</div>{areaCount > 14 && <div style={{ fontSize: 12, color: C.yellow, marginTop: 4 }}>Heads up: {areaCount} areas listed. Keep it to 14 or fewer.</div>}</div>
                <div style={s.fg}>
                  <label style={s.label}>Services offered *</label>
                  {form.services.map((svc, i) => (<div key={i} style={{ display: "flex", gap: 8, marginBottom: 8 }}><input style={{ ...s.input, flex: 1 }} placeholder={`Service ${i+1}`} value={svc} onChange={e => updateService(i, e.target.value)} />{form.services.length > 1 && <button onClick={() => removeService(i)} style={{ padding: "8px 10px", background: "transparent", border: `1px solid ${C.border}`, borderRadius: 8, color: C.red, cursor: "pointer" }}>✕</button>}</div>))}
                  <button onClick={addService} style={{ padding: "8px 14px", fontSize: 13, background: "transparent", border: `1px dashed ${C.border}`, borderRadius: 8, color: C.textMuted, cursor: "pointer", width: "100%" }}>+ Add Service</button>
                </div>
                <div style={s.fg}><label style={s.label}>Special things about your business <span style={s.hint}>(optional)</span></label><textarea style={s.textarea} value={form.differentiators} onChange={e => updateField("differentiators", e.target.value)} /><div style={s.hint}>Ex: 10+ years in business, veteran owned, fully insured, etc.</div></div>
                <div style={s.fg}><label style={s.label}>Hours of operation *</label><input style={s.input} value={form.hours} onChange={e => updateField("hours", e.target.value)} /></div>
                <div style={s.fg}><label style={s.label}>Instagram <span style={s.hint}>(optional)</span></label><input style={s.input} placeholder="https://www.instagram.com/yourbusiness/" value={form.socialInstagram} onChange={e => updateField("socialInstagram", e.target.value)} /></div>
                <div style={s.fg}><label style={s.label}>Facebook <span style={s.hint}>(optional)</span></label><input style={s.input} placeholder="www.facebook.com/yourbusiness" value={form.socialFacebook} onChange={e => updateField("socialFacebook", e.target.value)} /></div>
                <div style={s.fg}><label style={s.label}>BBB page link <span style={s.hint}>(optional)</span></label><input style={s.input} value={form.socialBBB} onChange={e => updateField("socialBBB", e.target.value)} /></div>
                <div style={s.fg}><label style={s.label}>TikTok page link <span style={s.hint}>(optional)</span></label><input style={s.input} value={form.socialTiktok} onChange={e => updateField("socialTiktok", e.target.value)} /></div>
                <div style={s.fg}><label style={s.label}>Yelp page link <span style={s.hint}>(optional)</span></label><input style={s.input} value={form.socialYelp} onChange={e => updateField("socialYelp", e.target.value)} /></div>
                <div style={s.fg}><label style={s.label}>Full business address *</label><input style={s.input} value={form.address} onChange={e => updateField("address", e.target.value)} /></div>
                <div style={s.fg}><label style={s.label}>Google Business Profile Link <span style={s.hint}>-- their GBP listing URL, for review CTAs</span></label><input style={s.input} placeholder="https://g.page/r/..." value={form.googleBusinessLink} onChange={e => updateField("googleBusinessLink", e.target.value)} /></div>
                <div style={s.fg}><label style={s.label}>Google Maps Embed Code <span style={s.hint}>-- paste the full iframe embed code from Google Maps "Share &gt; Embed a map"</span></label><textarea style={s.textarea} placeholder='<iframe src="https://www.google.com/maps/embed?..." ...></iframe>' value={form.googleMapsEmbed} onChange={e => updateField("googleMapsEmbed", e.target.value)} /></div>
              </div>

              <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: "16px 16px 4px", marginBottom: 24 }}>
                <div style={{ ...s.sectionTitle, color: C.accent }}>Strategy &amp; Branding <span style={{ fontWeight: 400, textTransform: "none", letterSpacing: 0 }}>-- internal, VirtexDigital fills this in</span></div>
                <div style={s.fg}><label style={s.label}>Niche / Trade</label><select style={s.select} value={form.niche} onChange={e => updateField("niche", e.target.value)}><option value="">Select...</option>{NICHES.map(n => <option key={n} value={n}>{n}</option>)}</select></div>
                {form.niche === "Other" && <div style={s.fg}><label style={s.label}>Specify Niche</label><input style={s.input} value={form.nicheOther} onChange={e => updateField("nicheOther", e.target.value)} /></div>}
                <div style={s.fg}><label style={s.label}>Description <span style={s.hint}>-- short internal summary of what they do</span></label><textarea style={s.textarea} value={form.description} onChange={e => updateField("description", e.target.value)} /></div>
                <div style={s.row}><div style={s.fg}><label style={s.label}>Years in Business</label><input style={s.input} value={form.yearsInBusiness} onChange={e => updateField("yearsInBusiness", e.target.value)} /></div><div style={s.fg}><label style={s.label}>Brand Colors</label><input style={s.input} value={form.brandColors} onChange={e => updateField("brandColors", e.target.value)} /></div></div>
                <div style={s.row}><div style={s.fg}><label style={s.label}>Brand Fonts</label><input style={s.input} value={form.brandFonts} onChange={e => updateField("brandFonts", e.target.value)} /></div><div style={s.fg}><label style={s.label}>Brand Tone</label><input style={s.input} value={form.brandTone} onChange={e => updateField("brandTone", e.target.value)} /></div></div>
                <div style={s.fg}><label style={s.label}>Additional Notes</label><textarea style={s.textarea} value={form.additionalNotes} onChange={e => updateField("additionalNotes", e.target.value)} /></div>
              </div>
            </>
            );
          })()}

          {/* Stage selector */}
          <div style={{ ...s.section, marginTop: 8 }}>
            <div style={s.sectionTitle}>Pipeline Outputs</div>
            {PIPELINE_STAGES.map(st => {
              const isDep = st.dependsOn && !selectedStages[st.dependsOn];
              return (<label key={st.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 16px", marginBottom: 8, background: selectedStages[st.id] ? C.surfaceAlt : "transparent", border: `1px solid ${selectedStages[st.id] ? st.color : C.border}`, borderRadius: 10, cursor: "pointer", opacity: isDep ? 0.5 : 1 }}>
                <input type="checkbox" checked={selectedStages[st.id]} onChange={() => toggleStage(st.id)} style={{ accentColor: st.color, width: 18, height: 18 }} />
                <span style={{ fontSize: 18 }}>{st.icon}</span>
                <div style={{ flex: 1 }}><div style={{ fontSize: 13, fontWeight: 600, color: C.white }}>{st.label}{st.dependsOn && <span style={{ fontSize: 11, color: C.textMuted, fontWeight: 400, marginLeft: 6 }}>requires {PIPELINE_STAGES.find(p => p.id === st.dependsOn)?.label}</span>}</div><div style={{ fontSize: 12, color: C.textMuted }}>{st.desc}</div></div>
                {outputs[st.id] && <span style={{ fontSize: 11, color: st.color, fontWeight: 600, background: `${st.color}15`, padding: "2px 8px", borderRadius: 16 }}>Done</span>}
                {loadingStage === st.id && <div style={{ width: 16, height: 16, border: `2px solid ${C.border}`, borderTopColor: st.color, borderRadius: "50%", animation: "spin 0.8s linear infinite" }} />}
              </label>);
            })}
          </div>

          {/* Progress bar */}
          {(loadingStage || pipelineProgress.length > 0) && (
            <div style={{ display: "flex", gap: 6, alignItems: "center", margin: "12px 0", padding: "10px 14px", background: C.surface, borderRadius: 8, border: `1px solid ${C.border}` }}>
              {PIPELINE_STAGES.filter(st => selectedStages[st.id]).map((st, i, arr) => (
                <div key={st.id} style={{ display: "flex", alignItems: "center", gap: 5 }}>
                  <div style={{ width: 22, height: 22, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 700, background: pipelineProgress.includes(st.id) ? st.color : loadingStage === st.id ? `${st.color}30` : C.surfaceAlt, color: pipelineProgress.includes(st.id) ? C.white : C.textMuted, border: loadingStage === st.id ? `2px solid ${st.color}` : "none" }}>{pipelineProgress.includes(st.id) ? "✓" : st.icon}</div>
                  <span style={{ fontSize: 11, color: loadingStage === st.id ? st.color : pipelineProgress.includes(st.id) ? C.text : C.textMuted }}>{st.label}</span>
                  {i < arr.length - 1 && <span style={{ color: C.border, margin: "0 2px" }}>→</span>}
                </div>
              ))}
            </div>
          )}

          {/* Action buttons */}
          <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
            <button onClick={runPipeline} disabled={!canGenerate || !anySelected || !!loadingStage} style={{
              flex: 2, minWidth: 160, padding: "14px 20px", fontSize: 14, fontWeight: 700, border: "none", borderRadius: 10,
              background: (canGenerate && anySelected && !loadingStage) ? C.accent : `${C.accent}40`, color: C.white,
              cursor: (canGenerate && anySelected && !loadingStage) ? "pointer" : "not-allowed",
            }}>
              {loadingStage ? `Running: ${PIPELINE_STAGES.find(p => p.id === loadingStage)?.label}...` : "Run Pipeline"}
            </button>
            <button onClick={addToQueue} disabled={!canGenerate || !anySelected || !!loadingStage} style={{
              flex: 1, minWidth: 120, padding: "14px 16px", fontSize: 13, fontWeight: 600, borderRadius: 10, cursor: canGenerate && anySelected ? "pointer" : "not-allowed",
              background: "transparent", border: `1px solid ${canGenerate && anySelected ? C.coral : C.border}`, color: canGenerate && anySelected ? C.coral : C.textMuted,
            }}>
              + Add to Queue
            </button>
            {hasAnyOutput && (
              <>
                <button onClick={handleSaveProject} disabled={saveStatus === "saving"} style={{ padding: "14px 16px", fontSize: 13, fontWeight: 600, border: "none", borderRadius: 10, cursor: "pointer", background: saveStatus === "saved" ? C.green : saveStatus === "error" ? C.red : C.yellow, color: C.bg }}>
                  {saveStatus === "saving" ? "..." : saveStatus === "saved" ? "Saved!" : currentProjectId ? "Update" : "Save"}
                </button>
                <button onClick={resetAll} style={{ padding: "14px 16px", fontSize: 13, fontWeight: 600, background: "transparent", border: `1px solid ${C.border}`, borderRadius: 10, color: C.textMuted, cursor: "pointer" }}>New</button>
              </>
            )}
          </div>

          {/* Loading */}
          {loadingStage && (
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", padding: "32px 24px", gap: 10 }}>
              <div style={{ width: 28, height: 28, border: `3px solid ${C.border}`, borderTopColor: PIPELINE_STAGES.find(p => p.id === loadingStage)?.color || C.accent, borderRadius: "50%", animation: "spin 0.8s linear infinite" }} />
              <div style={{ fontSize: 13, color: C.textMuted }}>{{ website: "Building website prompt... 30-60s", animation: "Generating animation prompt... 30-60s", presentation: "Generating presentation... 20-40s", outreach: "Researching + writing outreach... 30-60s" }[loadingStage]}</div>
            </div>
          )}

          {/* Outputs */}
          {hasAnyOutput && (
            <div ref={outputRef} style={{ marginTop: 24, background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12, overflow: "hidden" }}>
              <div style={{ display: "flex", borderBottom: `1px solid ${C.border}`, overflowX: "auto" }}>
                {PIPELINE_STAGES.filter(st => outputs[st.id]).map(st => (
                  <button key={st.id} onClick={() => setActiveTab(st.id)} style={{ flex: 1, padding: "10px 10px", fontSize: 11, fontWeight: 600, border: "none", cursor: "pointer", whiteSpace: "nowrap", background: activeTab === st.id ? C.surfaceAlt : "transparent", color: activeTab === st.id ? st.color : C.textMuted, borderBottom: activeTab === st.id ? `2px solid ${st.color}` : "2px solid transparent" }}>
                    {st.icon} {st.label}
                  </button>
                ))}
              </div>
              {outputs[activeTab] && (
                <>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 16px", borderBottom: `1px solid ${C.border}` }}>
                    <span style={{ fontSize: 12, color: C.textMuted }}>{outputs[activeTab].length.toLocaleString()} chars</span>
                    {(activeTab === "website" || activeTab === "animation") && outputs[activeTab].length > 50000 && <span style={{ fontSize: 11, color: C.red, fontWeight: 600, background: `${C.red}15`, padding: "2px 8px", borderRadius: 16 }}>Over 50K</span>}
                  </div>
                  <div style={{ padding: 16, maxHeight: 450, overflow: "auto", fontSize: 12, lineHeight: 1.6, whiteSpace: "pre-wrap", color: C.text, fontFamily: "'SF Mono', 'Fira Code', monospace" }}>{outputs[activeTab]}</div>
                  <div style={{ display: "flex", gap: 8, padding: "10px 16px", borderTop: `1px solid ${C.border}` }}>
                    <button onClick={() => copyOutput(activeTab)} style={{ flex: 1, padding: "9px 14px", fontSize: 12, fontWeight: 600, border: "none", borderRadius: 8, cursor: "pointer", background: copied === activeTab ? C.green : copyError ? C.red : (PIPELINE_STAGES.find(p => p.id === activeTab)?.color || C.accent), color: C.white }}>{copied === activeTab ? "Copied!" : copyError ? "Copy failed, select text manually" : "Copy"}</button>
                    <button onClick={() => downloadFile(activeTab)} style={{ padding: "9px 14px", fontSize: 12, fontWeight: 600, border: `1px solid ${C.border}`, borderRadius: 8, cursor: "pointer", background: "transparent", color: PIPELINE_STAGES.find(p => p.id === activeTab)?.color }}>Download</button>
                  </div>
                </>
              )}
            </div>
          )}

          {Object.entries(errors).filter(([,v]) => v).map(([stage, err]) => (
            <div key={stage} style={{ marginTop: 10, padding: "10px 14px", background: "#2D1518", border: `1px solid ${C.red}`, borderRadius: 8, color: C.red, fontSize: 12 }}>
              {PIPELINE_STAGES.find(p => p.id === stage)?.label}: {err}
            </div>
          ))}
        </>
      )}
    </div>
  );
}
