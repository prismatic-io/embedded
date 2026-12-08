/**
 * Demo data. The first login for an email creates a tenant with a random
 * company name and fills it with contacts and issues, so every demo starts
 * with something to look at. Edit the lists below to fit your demo.
 */

import type { Contact, ContactStatus } from "./records/contacts.ts";
import { createContact } from "./records/contacts.ts";
import type { IssuePriority, IssueStatus } from "./records/issues.ts";
import { createIssue } from "./records/issues.ts";
import type { TenantScope } from "./records/scope.ts";

const COMPANY_NAMES = [
  "Wayne",
  "Halcyon",
  "Northwind",
  "Bluebird",
  "Cobalt",
  "Juniper",
  "Summit",
  "Redwood",
  "Lighthouse",
  "Granite",
  "Evergreen",
  "Silverline",
  "Brightwater",
  "Ironwood",
  "Foxglove",
  "Harbor",
  "Meridian",
  "Pinecrest",
  "Kestrel",
  "Copperfield",
  "Starling",
  "Riverbend",
  "Oakridge",
  "Tidewater",
  "Sterling",
  "Aspen",
  "Beacon",
];

const COMPANY_SUFFIXES = [
  "Logistics",
  "Health",
  "Analytics",
  "Manufacturing",
  "Foods",
  "Energy",
  "Labs",
  "Freight",
  "Outfitters",
  "Robotics",
  "Financial",
  "Media",
  "Supply Co.",
  "Systems",
  "Dental",
  "Realty",
  "Aerospace",
  "Biotech",
  "Hospitality",
  "Partners",
];

const FIRST_NAMES = [
  "Ava",
  "Liam",
  "Sofia",
  "Noah",
  "Maya",
  "Ethan",
  "Priya",
  "Lucas",
  "Chloe",
  "Mateo",
  "Hannah",
  "Omar",
  "Grace",
  "Diego",
  "Zoe",
  "Samuel",
  "Aisha",
  "Henry",
  "Mei",
  "Jonah",
  "Elena",
  "Kofi",
  "Nora",
  "Ravi",
];

const LAST_NAMES = [
  "Patel",
  "Nguyen",
  "Garcia",
  "Okafor",
  "Kim",
  "Johansson",
  "Rossi",
  "Murphy",
  "Silva",
  "Cohen",
  "Tanaka",
  "Haddad",
  "Fischer",
  "Lopez",
  "Walsh",
  "Mensah",
  "Novak",
  "Reyes",
  "Andersen",
  "Shah",
  "Dubois",
  "Park",
];

const TITLES = [
  "Operations Manager",
  "VP of Sales",
  "IT Director",
  "Customer Success Lead",
  "Procurement Specialist",
  "CFO",
  "Head of Engineering",
  "Office Manager",
  "Marketing Director",
  "Product Manager",
  "Support Engineer",
  null,
];

const ISSUES: { title: string; description: string }[] = [
  {
    title: "Invoices fail to sync after renewal",
    description:
      "Since the account renewed, new invoices don't appear in the billing system. Older invoices are fine.",
  },
  {
    title: "SSO login loops back to the sign-in page",
    description:
      "Users on Okta get redirected to sign-in repeatedly. Clearing cookies doesn't help.",
  },
  {
    title: "Export to CSV drops the last column",
    description: "Exports from the Orders report are missing the Notes column.",
  },
  {
    title: "Request: bulk edit for contact owners",
    description:
      "The customer wants to reassign 300 contacts at once when a rep leaves.",
  },
  {
    title: "Dashboard loads slowly in the morning",
    description: "Page load is over 10 seconds between 8 and 9am Eastern.",
  },
  {
    title: "Webhook deliveries retried too often",
    description:
      "Their endpoint returns 202, and they want to confirm that counts as success.",
  },
  {
    title: "Add a Spanish translation of notification emails",
    description: "Their field team in Mexico gets English emails today.",
  },
  {
    title: "Duplicate contacts after the spreadsheet import",
    description:
      "About 40 contacts were imported twice. Emails match; names differ in case.",
  },
  {
    title: "Password reset email lands in spam",
    description:
      "Reported by two users at the same company. SPF looks fine on our side.",
  },
  {
    title: "Mobile app crashes when attaching a photo",
    description:
      "Android 15, app version 4.2. Happens with photos larger than 10 MB.",
  },
  {
    title: "Question about API rate limits",
    description:
      "They plan a nightly sync of 50,000 records and want to know the limits.",
  },
  {
    title: "Timezone is wrong on scheduled reports",
    description:
      "Reports scheduled for 7am arrive at 7am UTC instead of their local time.",
  },
  {
    title: "Cannot remove a deactivated user from a team",
    description:
      "The remove button is disabled for users who were deactivated last month.",
  },
  {
    title: "Search ignores accented characters",
    description: 'Searching for "Jose" doesn\'t find "José".',
  },
  {
    title: "Onboarding checklist stuck at 80%",
    description:
      "Every step is complete, but the progress bar never reaches 100%.",
  },
  {
    title: "Connect our helpdesk to Acme",
    description:
      "They want new tickets in their helpdesk to create Acme issues automatically.",
  },
  {
    title: "Chatter alerts stopped for urgent issues",
    description:
      "Urgent issues used to post to #support-escalations. Nothing since Tuesday.",
  },
  {
    title: "Billing contact should receive invoices",
    description:
      "Invoices go to the account owner; they should go to the billing contact.",
  },
];

const CONTACT_STATUSES: ContactStatus[] = [
  "lead",
  "lead",
  "customer",
  "customer",
  "customer",
  "churned",
];
const ISSUE_STATUSES: IssueStatus[] = [
  "todo",
  "todo",
  "in_progress",
  "in_progress",
  "done",
  "done",
  "canceled",
];
const ISSUE_PRIORITIES: IssuePriority[] = [
  "none",
  "low",
  "low",
  "medium",
  "medium",
  "high",
  "urgent",
];

const pick = <T>(items: readonly T[]): T =>
  items[Math.floor(Math.random() * items.length)];

/** A random sample of `count` distinct items. */
function sample<T>(items: readonly T[], count: number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, count);
}

/** A random company name, such as "Wayne Logistics". */
export function randomCompanyName(): string {
  return `${pick(COMPANY_NAMES)} ${pick(COMPANY_SUFFIXES)}`;
}

const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** A time in the last `days` days, so the seeded records look lived-in. */
const daysAgo = (days: number) =>
  new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

/** Fills a new tenant with ~12 contacts and ~15 issues. No webhooks fire. */
export function seedTenant(scope: TenantScope, assigneeEmail: string): void {
  const contacts: Contact[] = [];
  const companies = sample(COMPANY_NAMES, 8).map(
    (name) => `${name} ${pick(COMPANY_SUFFIXES)}`,
  );
  const names = sample(FIRST_NAMES, 12).map((first) => [
    first,
    pick(LAST_NAMES),
  ]);

  // Oldest first, so the newest records are at the top of each list.
  names.forEach(([firstName, lastName], index) => {
    const company = pick(companies);
    contacts.push(
      createContact(
        scope,
        {
          firstName,
          lastName,
          email: `${slug(firstName)}.${slug(lastName)}@${slug(company)}.example.com`,
          phone: `+1 555-01${String(index).padStart(2, "0")}`,
          company,
          title: pick(TITLES),
          status: pick(CONTACT_STATUSES),
        },
        { emit: false, createdAt: daysAgo(60 - index * 4) },
      ),
    );
  });

  sample(ISSUES, 15).forEach((issue, index) => {
    createIssue(
      scope,
      {
        ...issue,
        status: pick(ISSUE_STATUSES),
        priority: pick(ISSUE_PRIORITIES),
        assigneeEmail: Math.random() < 0.6 ? assigneeEmail : null,
        contactId: Math.random() < 0.7 ? pick(contacts).id : null,
      },
      { emit: false, createdAt: daysAgo(30 - index * 2) },
    );
  });
}
