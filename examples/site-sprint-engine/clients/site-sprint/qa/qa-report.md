# QA: Site Sprint

Verdict: **NEEDS WORK**

| Result | Check | Evidence |
|---|---|---|
| FAIL | real business data (no TODO placeholders) | missing/placeholder: legalName, state, postalAddress, bookingUrl, phone (fictional 555 number), ownerPhone (fictional 555 number), ownerEmail (placeholder .example domain), domain (placeholder .example domain), formEndpoint (placeholder .example domain) |
| PASS | every page indexable (no noindex) | index.html, thanks.html |
| PASS | mobile viewport on every page | 2 pages |
| PASS | tap-to-call in header + hero + sticky bar | data-track markers |
| PASS | tel: links use E.164 | href="tel:+15550100100" |
| PASS | quote form posts to speed-to-lead endpoint | action="https://leads.sitesprint.example/lead" |
| PASS | SMS consent on form | consent checkbox |
| PASS | license shown | n/a (agency) |
| PASS | service-area pages built | n/a |
| PASS | brand contrast ≥ 4.5:1 (button text) | primary #111827, accent #22C55E |
| PASS | page weight < 100 KB | 9 KB index |
| PASS | form inputs labelled | label[for] per input |
| PASS | mobile: call button above the fold | y=338 h=49 in 844px; qa/mobile.png |
| PASS | mobile: tap targets ≥ 44px | 0 undersized |
| PASS | mobile: no horizontal scroll | ok |
| PASS | mobile: no script errors | none |
| PASS | desktop: call button above the fold | y=272 h=53 in 900px; qa/desktop.png |
| PASS | desktop: tap targets ≥ 44px | 0 undersized |
| PASS | desktop: no horizontal scroll | ok |
| PASS | desktop: no script errors | none |

## Fulfillment plan

| Step | Owner | Task | Human gate | Status |
|---|---|---|---|---|
| intake | Customer Success Manager | Chase missing intake: legalName, state, postalAddress, bookingUrl, phone (fictional 555 number), ownerPhone (fictional 555 number), ownerEmail (placeholder .example domain), domain (placeholder .example domain), formEndpoint (placeholder .example domain) |  | pending |
| brand | UI Designer | Brand tokens {"primary":"#111827","accent":"#22C55E"} checked for contrast |  | done |
| copy | Content Creator | Final copy from template + intake facts only |  | done |
| seo | SEO Specialist | Service-area pages: n/a; LocalBusiness schema; GBP categories, services and website link |  | done |
| tracking | Tracking & Measurement Specialist | Tracking number (555) 010-0100 forwards to (555) 010-0199; call + form conversion events |  | pending |
| a2p | Legal Compliance Checker | Register A2P 10DLC brand + campaign for the texting number (carrier vetting) | yes | pending |
| speed | Agents Orchestrator | Point Twilio voice + status webhooks and the site form at the speed-to-lead service |  | pending |
| build | Frontend Developer | Production build for sitesprint.example |  | done |
| qa | Evidence Collector | Screenshots, test call, test form, missed-call text, accessibility scan |  | pending |
| gate | Reality Checker | GO / NEEDS WORK |  | pending |
| dns | Agents Orchestrator | DNS cutover for sitesprint.example | yes | pending |
| welcome | Customer Success Manager | Welcome email + what to expect; Day-14 check-in; Day-30 first report |  | pending |
