import { PATHS } from "../lib/paths";
import { DRAFT_NOTICE, FAQ, HOW_STEPS, PRIVACY, SECURITY, TERMS } from "../lib/publicContent";
import { ButtonLink, DraftBanner, List, PageHeading, Section, useTitle } from "./ui";

export function HowItWorks() {
  useTitle("How it works");
  return (
    <>
      <PageHeading eyebrow="How it works" lead="Read-only from start to finish. A person approves everything.">
        From a hand-built setup to reviewed Terraform
      </PageHeading>
      <ol className="max-w-3xl space-y-4">
        {HOW_STEPS.map((s, i) => (
          <li key={s.title} className="flex gap-4 rounded border border-line/40 p-4">
            <span aria-hidden="true" className="font-display text-3xl font-semibold text-line">
              {i + 1}
            </span>
            <div>
              <h2 className="font-display text-xl font-semibold uppercase tracking-wide text-paper">{s.title}</h2>
              <p className="mt-1 text-sm leading-relaxed text-paper/90">{s.body}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-6 max-w-3xl text-sm text-paper/90">
        Not built yet: scanning a real AWS account, and reusable modules. Everything above runs on the sample estate or a file you upload.
      </p>
      <div className="mt-8 flex gap-3">
        <ButtonLink to={PATHS.requestAccess} primary>
          Request access
        </ButtonLink>
        <ButtonLink to={PATHS.security}>Security</ButtonLink>
      </div>
    </>
  );
}

export function Security() {
  useTitle("Security and permissions");
  return (
    <>
      <PageHeading eyebrow="Security and permissions" lead="What this tool will and will not ask for, and what it keeps.">
        Read-only, and no keys
      </PageHeading>
      <Section title="What we never ask for or accept">
        <List items={SECURITY.never} />
      </Section>
      <Section title="How AWS will connect (planned, not built yet)">
        <p>The scanner does not exist yet, so nothing below is live. This is the design it will follow:</p>
        <ol className="list-decimal space-y-1.5 pl-5">
          {SECURITY.planned.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
        <p>
          The External ID is a value unique to you. It stops another customer from tricking the service into reading your account.
        </p>
      </Section>
      <Section title="The exact policy">
        <p>
          Not published yet, because the scanner is not built and we will not guess at it. It will be published here in full, as metadata-only
          read permissions, before connecting AWS opens.
        </p>
      </Section>
      <Section title="What is stored today">
        <List items={SECURITY.storedToday} />
        <p>Storage location and retention periods are still to be decided. See the privacy draft.</p>
      </Section>
    </>
  );
}

export function Faq() {
  useTitle("FAQ");
  return (
    <>
      <PageHeading eyebrow="FAQ">Straight answers</PageHeading>
      <dl className="max-w-3xl space-y-6">
        {FAQ.map((f) => (
          <div key={f.q}>
            <dt className="font-display text-xl font-semibold uppercase tracking-wide text-paper">{f.q}</dt>
            <dd className="mt-1 text-sm leading-relaxed text-paper/90">{f.a}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

function Legal({ title, rows }: { title: string; rows: readonly { h: string; p: string }[] }) {
  useTitle(title);
  return (
    <>
      <PageHeading eyebrow="Draft">{title}</PageHeading>
      <DraftBanner>{DRAFT_NOTICE}</DraftBanner>
      {rows.map((r) => (
        <Section key={r.h} title={r.h}>
          <p>{r.p}</p>
        </Section>
      ))}
    </>
  );
}

export const Privacy = () => <Legal title="Privacy" rows={PRIVACY} />;
export const Terms = () => <Legal title="Terms" rows={TERMS} />;

export function PublicNotFound() {
  useTitle("Not found");
  return (
    <>
      <PageHeading eyebrow="404">This page does not exist</PageHeading>
      <ButtonLink to={PATHS.home} primary>
        Go to the home page
      </ButtonLink>
    </>
  );
}
