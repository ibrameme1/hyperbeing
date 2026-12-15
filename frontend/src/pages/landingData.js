// Content for the landing page. Kept apart from the component so the page,
// its FAQ structured data and the prerender all read one source of truth.
//
// Slide images live in /public/landing/{slides,thumbs}/sNN.webp. Every frame is
// a real HyperBeing slide. s19 and s36 were removed on purpose (a real
// competitor brand, and a co-branded beauty concept); s20 was re-rendered
// with a fictional competitor ("Kestrel") and new numbers. Don't bring the
// originals back.

export const thumb = (id) => `/landing/thumbs/${id}.webp`;
export const full = (id) => `/landing/slides/${id}.webp`;

// Descriptive alt text: these images carry most of the page's meaning, so
// crawlers and screen readers get a sentence for each.
export const SLIDE_ALT = {
  s01: "Strategy slide: Pakistanis don't lack fuel stations, they lack a reason to come back",
  s02: 'Isometric city map of fuel stations with market share callouts',
  s03: 'Isometric cutaway of a fuel station reimagined as a community stop',
  s04: 'Five-layer loyalty program drawn as a building cutaway',
  s05: 'Cultural insight slide: every rider fuels more than a vehicle',
  s06: 'Campaign slide: launched at 30,000 feet, passengers celebrating on a flight',
  s07: 'Campaign slide: visa officers came to you, with phone story frames',
  s08: 'Retail activation slide: queues forming in a supermarket aisle',
  s09: 'Campaign slide: limited flavor nationalities app mockup',
  s10: 'Broadcast takeover slide: the whole country watches cricket',
  s11: 'Concept slide: sky interventions with phone video mockups',
  s12: 'Creator challenge slide: two strips, one blindfold',
  s13: 'Campus pop-up slide: students around a vending machine',
  s14: 'Creator series slide: an Italian chef reacts on camera',
  s15: 'Product key visual: passengers celebrating with noodle packs',
  s16: 'Cinematic slide: awareness without access is just a missed sale at scale',
  s17: 'Cinematic slide: a strategist in front of a wall map, same routes 2015 to 2024',
  s18: 'Isometric before and after slide: same team, different outcome',
  s20: 'Data slide: Kestrel is outreaching us town by town, with map, bar chart and retail photos',
  s21: 'Cinematic slide: the average professional spends 4 hours building one deck',
  s22: 'Bar chart slide: AI has eaten every productivity category except one',
  s23: 'Product slide: the HyperBeing studio building an investor deck',
  s24: 'Metaphor slide: every category has fallen, one has not',
  s25: 'Heatmap slide: the enterprise stack is cold, presentations still burning',
  s26: "Area chart slide: the gap doesn't close itself",
  s27: 'Newspaper slide: every disruption has been reported except this one',
  s28: 'Three phone screens: place, participation, proof',
  s29: 'Press coverage slide: the magazine covers and headlines publishers ran',
  s30: 'Case study slide: the sauce brand that became a noodle brand',
  s31: 'Teaser slide: a split-flap board reading October, Samyang takeover',
  s32: 'Product hero slide: hot gochujang noodles',
  s33: 'Retail key visual: four destinations, one aisle, as boarding passes',
  s34: 'Product key visual: global flavors, back bigger',
  s35: "Culture slide: don't chase the culture, be in it",
  s37: 'Street campaign slide: the flavor challenge in a busy market',
  s38: 'Comparison slide: Gen Z creators versus traditional fuel',
  s39: 'Cinematic slide: distribution trucks, every month of delay is a month they embed',
  s40: 'UGC slide: what about the other 150 people on the flight',
  s41: 'Storyboard slide: 25 seconds, three beats',
};

export const ALL = Object.keys(SLIDE_ALT);

export const WALL = ['s16', 's09', 's33', 's04', 's18', 's29', 's10', 's37', 's40', 's32', 's03', 's31', 's07', 's25', 's38', 's12', 's27', 's05', 's20', 's34', 's14', 's28', 's01', 's39', 's30'];

export const CASE = [
  ['s06', 'The launch'], ['s09', 'Scarcity mechanic'], ['s07', 'Field activation'], ['s08', 'Retail moment'],
  ['s14', 'Creator series'], ['s13', 'Campus pop-up'], ['s41', 'On-flight UGC'], ['s10', 'Broadcast takeover'],
  ['s28', 'Three-screen strategy'], ['s29', 'Press coverage'], ['s33', 'Retail key visual'], ['s32', 'Product hero'],
];

export const RANGE = {
  'Campaign storytelling': { ids: ['s07', 's06', 's11', 's12', 's39', 's40', 's10'], note: 'Campaign pitches with characters, UGC mockups, phone frames and press layouts, composed for each slide.' },
  'Strategy & data': { ids: ['s20', 's18', 's22', 's26', 's25', 's27', 's23'], note: 'Board and consulting decks where charts, maps and callouts are drawn to the numbers in your brief.' },
  'Systems & explainers': { ids: ['s04', 's03', 's02', 's01', 's05', 's38', 's28'], note: 'Isometric cutaways and illustrated systems that turn a five-layer strategy into something people remember.' },
  'Product & launch': { ids: ['s32', 's33', 's37', 's30', 's15', 's29', 's35'], note: 'Key visuals, packaging and launch slides with the polish of a print ad.' },
  'Cinematic metaphor': { ids: ['s16', 's31', 's17', 's21', 's24', 's34', 's18'], note: 'Single-image argument slides. One frame, one idea, no bullet points.' },
};

export const STUDIO_SLIDES = [
  ['s21', 'The 4-hour deck'], ['s22', 'AI ate every category'], ['s24', 'Except one'],
  ['s25', 'The cold stack'], ['s26', 'The gap'], ['s23', 'The product'],
];

// The "just talk" demo: a real-sounding ramble, the files dropped in while
// talking ([name, share of the ramble spoken when it appears]) and the three
// slides from the noodle campaign it matches.
export const RAMBLE = {
  text: "okay so, um, we're launching a hot gochujang noodle next month. limited flavors, like four countries in one aisle. it's for gen z, they travel and they film everything. I want the launch to happen on a plane, at thirty thousand feet, people losing it over noodles. sales numbers are in the sheet, logo's the red one. make it feel like a campaign pitch, not a report.",
  files: [['flavor_sales.xlsx', 0.45], ['brand_logo.png', 0.72], ['moodboard.pdf', 0.92]],
  slides: ['s06', 's32', 's33'],
};

// Mirrors Pricing.jsx (the checkout page) and backend config/credits.js.
// 18 credits per slide, so a five-slide deck is 90 credits.
export const CREDITS_PER_DECK = 90;
export const FREE_CREDITS = 54;

export const PLANS = [
  {
    // Monthly billing only (no annual price on Stripe).
    key: 'basic', name: 'Basic', for: 'For first-time AI presentation makers',
    monthly: 25, discount: 0, monthlyOnly: true, credits: 1200,
    features: ['Standard speed', '3 slides in parallel', 'PowerPoint, PDF & PNG export', 'Add slides & reference image uploads', 'Email support'],
  },
  {
    key: 'pro', name: 'Pro', for: 'For people who present every week', popular: true,
    monthly: 65, discount: 0.2, credits: 3200,
    features: ['Everything in Basic', 'Fast generation', '6 slides in parallel', 'Design Mode: AI images & video', 'Early feature access', 'Priority support'],
  },
];

export const ULTRA_TIERS = [
  { credits: 8000, price: 149, annualDiscount: 0.22 },
  { credits: 11200, price: 209, annualDiscount: 0.25 },
  { credits: 14400, price: 269, annualDiscount: 0.28 },
  { credits: 16000, price: 299, annualDiscount: 0.30 },
];

export const ULTRA_FEATURES = ['Everything in Pro', 'Fastest generation', 'Unlimited parallel generation', 'Custom brand kits', 'Dedicated support'];

// Business plans, per seat per month. Mirrors backend PLANS (stripeService.js)
// and BUSINESS_PLANS (config/credits.js): list = the struck-through price,
// monthly = the first month, annual = the first year. Renewal prices are
// disclosed at checkout, not here.
export const BUSINESS_PLANS = [
  {
    key: 'team', name: 'Team', for: 'For small teams',
    list: 119, monthly: 90, annual: 68, credits: 4500, minSeats: 2, defaultSeats: 5,
    features: ['Everything in Pro', 'Every teammate gets their own login', 'Invite and remove people anytime', 'Add or remove seats yourself', 'One invoice for the whole team', 'Priority support'],
  },
  {
    key: 'scale', name: 'Scale', for: 'For high-volume teams', popular: true,
    list: 430, monthly: 240, annual: 160, credits: 12000, minSeats: 5, defaultSeats: 5,
    features: ['Everything in Team', 'Our highest credits per seat', 'Custom brand kits', 'Dedicated support'],
  },
];

export const ENTERPRISE_FEATURES = ['Custom credit volumes', 'SSO and audit logs', 'Invoicing and flexible billing', 'SLA and a dedicated success manager', 'Priority onboarding for your team'];
export const SALES_EMAIL = 'team@hyperbeing.co';

// Visible FAQ and FAQPage JSON-LD are generated from this list, so they can
// never drift apart.
export const FAQ = [
  {
    q: 'What does HyperBeing do?',
    a: 'HyperBeing is an AI presentation maker that works like a design hire you brief. Hand it your notes, files and the angle you want, or just talk. It reads everything, proposes a slide plan, then composes every slide from scratch: generated imagery plus real, editable text, charts and shapes, instead of filling in a template.',
  },
  {
    q: 'Can I talk instead of typing my brief?',
    a: "Yes. Tap Talk it out in the brief box and ramble. Your words appear while you're still speaking, and you can attach files as you go. Speech is transcribed on your own device with open-source Whisper, so your audio is never uploaded.",
  },
  {
    q: 'Which AI presentation maker makes the most visually appealing slides?',
    a: "It depends on the job. Template-based tools are quick for text-first decks. HyperBeing is built for decks where the look carries the argument: every slide is composed from scratch for your industry and brand, with generated imagery, real charts and editable text, and exports to native PowerPoint. You can judge the output yourself: every example slide on this page was made by HyperBeing.",
  },
  {
    q: 'Can HyperBeing redesign my existing PowerPoint?',
    a: 'Yes. Upload the .pptx (or a PDF of it) and say you want it better. HyperBeing keeps your content and numbers, skips hidden slides, and rebuilds each slide from scratch instead of restyling the old template.',
  },
  {
    q: 'How is it different from Gamma or Canva?',
    a: "It holds large context. You can hand it a long, messy brief, PDFs, spreadsheets or an old deck, and it keeps the full thread instead of collapsing it into a generic layout. It also adapts the deck's style to your industry and audience, so a fintech board update and a fashion launch don't come out looking the same.",
  },
  {
    q: 'How much does HyperBeing cost?',
    a: 'Personal plans range from $25/month (Basic) to $299/month (Ultra 4) on monthly billing. Annual billing on Pro and Ultra lowers the cost, from $52/month for Pro to $209/month for Ultra 4. Teams pay per seat: Team from $68 and Scale from $160 per seat per month on annual billing. New accounts get 54 free credits, enough for a first 3-slide deck, with no card required.',
  },
  {
    q: 'Do you have plans for teams?',
    a: "Yes. Team is for small teams: $68 per seat per month on annual billing or $90 on monthly, with 4,500 credits per seat and a minimum of 2 seats. Scale is for high-volume teams: $160 per seat per month annually or $240 monthly, with 12,000 credits per seat and a minimum of 5 seats. Every seat is one person with their own login, their own decks and their own monthly credits. The admin invites people by email, removes them, and adds or drops seats from the team page, all on one invoice. For SSO, invoicing or custom volumes, ask about Enterprise.",
  },
  {
    q: 'How long does a deck take?',
    a: 'A typical deck takes 5 to 10 minutes from brief to finished slides, depending on length and detail. None of that time is manual design work.',
  },
  {
    q: "What's the difference between Ultra 1 and Ultra 4?",
    a: 'Only the monthly credits: 8,000, 11,200, 14,400 or 16,000. The bigger the credit level, the bigger the annual discount, from 22% up to 30%.',
  },
  {
    q: 'What can I export to?',
    a: 'PowerPoint (.pptx) with native, editable text boxes, charts and pictures, plus PDF and PNG. Exporting is always free.',
  },
  {
    q: 'Can I edit the slides after they are generated?',
    a: 'Yes. Text, shapes, charts and icons are real objects you can edit directly in HyperBeing or in PowerPoint after export. You can also ask Nova to change a slide in plain language.',
  },
  {
    q: 'Do I need design experience?',
    a: "No. That's what you're hiring it for. Write, paste or say the brief, and HyperBeing builds the deck.",
  },
  {
    q: 'Do you serve companies outside the United States?',
    a: 'Yes. HyperBeing is a web app available worldwide, with no location restrictions.',
  },
];

// What Nova says as the visitor scrolls. Keys match data-nova on sections.
export const NOVA_LINES = {
  hero: "Hi, I'm <b>Nova</b>, your new hire. I turn messy briefs into <b>decks people remember</b>.",
  marquee: 'My portfolio. Every frame is a real slide I made. <b>Tap one</b> to see it big.',
  wall: 'I let the templates go. I design <b>every slide from scratch</b>.',
  studio: 'My workday: you brief, I plan, I design, <b>you present</b>.',
  work: 'A whole campaign, told in pictures. <b>Keep scrolling</b>.',
  range: 'Board update or launch party? I change <b>register</b> to fit.',
  compare: '<b>Drag the line.</b> Same facts, very different slide.',
  numbers: 'Four hours a deck? <b>Not on my watch.</b>',
  features: 'I take notes well. Everything stays <b>editable</b> after I am done.',
  pricing: `Try me free: <b>${FREE_CREDITS} credits</b> covers your first 3 slides, on me.`,
  faq: 'Anything else? The answers are right here.',
  ramble: 'No brief? <b>Just talk.</b> I take rambles like a pro.',
  cta: "Ready when you are. Give me my <b>first assignment</b>.",
};
