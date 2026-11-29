// Per-trade conversion templates (UX Architect spec). Copy only states things
// that are true of any licensed contractor in the trade; business-specific
// facts (years, warranties, certifications) come from the intake, never here.

export const TRADES = {
  plumbing: {
    noun: 'plumber',
    palette: { primary: '#0B5FA5', accent: '#F2A900' },
    urgent: 'Water on the floor? Clogged drain? No hot water?',
    promise: 'Plumbing repair, drains and water heaters',
    services: ['Emergency Plumbing', 'Drain Cleaning', 'Water Heater Repair & Install', 'Leak Detection', 'Toilet & Faucet Repair', 'Sewer Line Repair'],
    faqs: [
      ['Do you charge extra for emergencies?', 'Call us and we will give you the price before any work starts.'],
      ['How fast can you get here?', 'Call now and we will give you an arrival window on the phone.'],
      ['Do you repair and replace water heaters?', 'Yes, tank and tankless. We can usually tell you over the phone whether repair or replacement makes more sense.'],
    ],
    formTopics: ['Leak / burst pipe', 'Clogged drain', 'Water heater', 'Toilet / faucet', 'Something else'],
  },
  hvac: {
    noun: 'HVAC company',
    palette: { primary: '#0E7490', accent: '#F97316' },
    urgent: 'AC quit? Furnace blowing cold?',
    promise: 'Heating & cooling repair, tune-ups and new systems',
    services: ['AC Repair', 'Furnace & Heat Pump Repair', 'New System Installation', 'Seasonal Tune-Ups', 'Ductwork', 'Indoor Air Quality'],
    faqs: [
      ['Should I repair or replace my system?', 'We will give you both options with prices so you can decide.'],
      ['Do you offer financing?', 'Ask us about financing options on new systems.'],
      ['How often should I get a tune-up?', 'Once before cooling season and once before heating season keeps systems running longest.'],
    ],
    formTopics: ['No cooling', 'No heat', 'New system quote', 'Tune-up', 'Something else'],
  },
  roofing: {
    noun: 'roofer',
    palette: { primary: '#7C2D12', accent: '#EAB308' },
    urgent: 'Leak after the storm? Missing shingles?',
    promise: 'Roof repair, replacement and storm-damage inspections',
    services: ['Roof Replacement', 'Roof Repair', 'Storm & Hail Damage', 'Insurance Claim Help', 'Gutters', 'Free Roof Inspection'],
    faqs: [
      ['Will insurance cover my roof?', 'It depends on your policy and the damage. We inspect, document what we find and walk you through the claim.'],
      ['How long does a replacement take?', 'Most homes are done in one to two days once materials arrive.'],
      ['Do you offer financing?', 'Ask us about financing options on replacements.'],
    ],
    formTopics: ['Leak', 'Storm damage', 'Replacement quote', 'Inspection', 'Something else'],
  },
  electrical: {
    noun: 'electrician',
    palette: { primary: '#1E3A8A', accent: '#FACC15' },
    urgent: 'Lost power? Breaker keeps tripping?',
    promise: 'Electrical repair, panels and installs',
    services: ['Electrical Repair', 'Panel Upgrades', 'EV Charger Installation', 'Lighting & Fixtures', 'Generator Installation', 'Outlets & Wiring'],
    faqs: [
      ['Is a tripping breaker dangerous?', 'It can be a sign of an overloaded or faulty circuit. Call us and we will tell you if it needs a visit today.'],
      ['Can you install an EV charger?', 'Yes. We check your panel capacity and handle the permit.'],
      ['Do I need a panel upgrade?', 'Older or undersized panels often need one for EV chargers, heat pumps or remodels. We will check.'],
    ],
    formTopics: ['No power / outage', 'Breaker tripping', 'Panel upgrade', 'EV charger', 'Something else'],
  },
};

// The agency's own site uses the same engine with a contractor-facing profile.
export const AGENCY = {
  noun: 'web agency for contractors',
  palette: { primary: '#111827', accent: '#22C55E' },
  urgent: 'Missing calls while you are on a job?',
  promise: 'A website that books jobs, live in 7 days',
  services: ['Conversion Website', 'Missed-Call Text-Back', '60-Second Speed-to-Lead', 'Review Engine', 'Google Business Profile Tune-Up', 'Call Tracking + Monthly Booked-Jobs Report'],
  faqs: [
    ['Do I have to sign a long contract?', 'No. Three-month minimum, then month to month.'],
    ['What do I have to do?', 'Fill in a 10-minute form. We write the copy, build the site, move your domain and set up tracking.'],
    ['What if it does not work?', 'If you do not hit the call target we set together in 60 days, we keep working for free until you do. Not there by day 90? Your setup fee comes back.'],
    ['Do you work with my trade?', 'Roofing, HVAC, plumbing and electrical contractors in the US.'],
  ],
  formTopics: ['Roofing', 'HVAC', 'Plumbing', 'Electrical', 'Other trade'],
};

export function profileFor(kind) {
  if (kind === 'agency') return AGENCY;
  const p = TRADES[kind];
  if (!p) throw new Error(`no template for "${kind}"`);
  return p;
}
