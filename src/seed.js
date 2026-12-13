// Creates the demo account (and two sample proposals) the first time the app starts.
import * as db from './db.js';

export const DEMO_EMAIL = 'demo@pitchlink.app';

export async function seedDemo() {
  if (await db.userByEmail(DEMO_EMAIL)) return;
  const u = await db.createUser({
    email: DEMO_EMAIL,
    name: 'Demo User',
    company: 'Northwind Studio',
    password: process.env.DEMO_PASSWORD || 'demo1234',
  });
  const key = process.env.DEMO_API_KEY || 'pk_demo_volopay_review';
  await db.q(`UPDATE users SET api_key=$1 WHERE id=$2`, [key, u.id]);

  const a = await db.createProposal(u.id, {
    title: 'Website redesign for Harbour Dental',
    client_name: 'Harbour Dental',
    client_email: 'ops@harbourdental.example',
    intro: 'Hi Priya,\n\nThanks for the call on Tuesday. Here is how we would turn your site into the main source of new patient bookings.',
    sections: [
      { heading: 'What we heard', body: '- Most bookings still come by phone\n- The site is slow on mobile\n- You want to promote Invisalign' },
      { heading: 'Scope', body: '**Discovery** (week 1), **design** (weeks 2-3), **build and launch** (weeks 4-6). Includes online booking integration and a treatment page template.' },
      { heading: 'Terms', body: '50% to start, 50% on launch. Two rounds of revisions per stage.' },
    ],
    line_items: [
      { description: 'Discovery and UX workshop', quantity: 1, unit_price: 1200 },
      { description: 'Design and build, 8 pages', quantity: 1, unit_price: 5400 },
      { description: 'Monthly care plan', quantity: 3, unit_price: 150, optional: true },
    ],
    currency: 'USD',
  });
  await db.setStatus(u.id, a.id, 'sent');
  await db.recordView(await db.getProposal(u.id, a.id));
  await db.respond(await db.getProposal(u.id, a.id), { decision: 'accept', name: 'Priya Raman', comment: 'Looking forward to it!' });

  const b = await db.createProposal(u.id, {
    title: 'Q1 bookkeeping retainer for Lumen Labs',
    client_name: 'Lumen Labs',
    intro: 'Hello team,\n\nA simple monthly retainer so your books are closed by the 5th of every month.',
    sections: [{ heading: 'Included', body: '- Monthly reconciliation\n- Expense categorisation\n- Management report' }],
    line_items: [{ description: 'Bookkeeping retainer (per month)', quantity: 3, unit_price: 900 }],
    currency: 'USD',
  });
  await db.setStatus(u.id, b.id, 'sent');
  await db.recordView(await db.getProposal(u.id, b.id));
  console.log(`Seeded demo account ${DEMO_EMAIL}`);
}
