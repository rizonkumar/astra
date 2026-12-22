import type { Metadata } from "next";

import {
  Contact,
  LegalPage,
  TextLink,
  type LegalSection,
} from "@/features/legal/components/legal-page";
import { getOperator, type Operator } from "@/features/legal/lib/operator";
import { LICENSE_URL } from "@/features/marketing/lib/content";
import { socialMetadata } from "@/lib/social-metadata";
import { TERMS_HREF } from "@/lib/routes";

const DESCRIPTION = "The rules for using Flint, in plain words.";

export const metadata: Metadata = {
  title: "Terms of service",
  description: DESCRIPTION,
  ...socialMetadata("Terms of service", DESCRIPTION),
  alternates: { canonical: TERMS_HREF },
};

const sectionsFor = (operator: Operator): LegalSection[] => [
  {
    id: "agreement",
    title: "The agreement",
    body: (
      <>
        <p>
          These terms are between you and{" "}
          {operator.name ? (
            <strong>{operator.name}</strong>
          ) : (
            "whoever runs this copy of Flint"
          )}{" "}
          (&ldquo;we&rdquo;). By using Flint you agree to them. If you use it
          for a company, you agree for that company and confirm that you may.
        </p>
        <p>
          Flint&apos;s source code is free under the{" "}
          <TextLink href={LICENSE_URL}>MIT license</TextLink>. These terms are
          about the service we run with it, and take nothing away from that
          license.
        </p>
      </>
    ),
  },
  {
    id: "account",
    title: "Your account",
    body: (
      <p>
        You must be at least 16. Give correct details, keep your sign-in safe
        and tell us if someone else gets into your account. You are responsible
        for what happens in it, and for whom you invite to your projects.
      </p>
    ),
  },
  {
    id: "content",
    title: "Your code and content",
    body: (
      <>
        <p>
          <strong>Your work is yours.</strong> You only give us the permission
          we need to run Flint for you: to store your content, show it to the
          people you share it with, and send it to the services you use through
          Flint. That permission ends when you delete the content.
        </p>
        <p>
          You need the rights to what you put into Flint. Keep your own copy of
          anything important; you can export your projects in Settings.
        </p>
      </>
    ),
  },
  {
    id: "ai",
    title: "What the AI makes",
    body: (
      <p>
        The agent&apos;s answers and code can be wrong, insecure or similar to
        existing work. Check them before you rely on them. You decide what runs
        and what you publish, and you are responsible for it. Between you and
        us, what the agent makes for you is yours.
      </p>
    ),
  },
  {
    id: "keys",
    title: "Other services and their costs",
    body: (
      <p>
        You bring your own keys and accounts for AI models, GitHub, Vercel,
        Netlify and tool servers. Their terms and prices apply, and{" "}
        <strong>they bill you directly</strong>. The costs Flint shows are
        estimates, and a budget you set here stops new steps but can&apos;t
        guarantee an exact amount. Set limits with the provider too.
      </p>
    ),
  },
  {
    id: "rules",
    title: "What isn't allowed",
    body: (
      <>
        <p>Don&apos;t use Flint to:</p>
        <ul>
          <li>break the law or the rights of others,</li>
          <li>
            make or spread malware, attack systems you have no permission to
            test, send spam or deceive people,
          </li>
          <li>mine cryptocurrency or resell the service,</li>
          <li>
            get around limits, overload the service, or get at data of other
            people.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: "service",
    title: "The service",
    body: (
      <p>
        We may change, limit or stop parts of Flint, and there are limits on
        projects, storage and requests. If we end the service we will tell you
        in time to export your work, unless the law or an emergency doesn&apos;t
        allow it.
      </p>
    ),
  },
  {
    id: "ending",
    title: "Ending it",
    body: (
      <p>
        You can stop at any time and delete your account in Settings → Account.
        We may suspend or close an account that breaks these terms or puts
        others at risk. Where we can, we tell you first and let you export your
        work.
      </p>
    ),
  },
  {
    id: "liability",
    title: "No warranty, and our liability",
    body: (
      <>
        <p>
          Flint is provided as it is. As far as the law allows, we make no
          promises about it: not that it always works, has no errors, or fits a
          particular purpose.
        </p>
        <p>
          As far as the law allows, we are not liable for indirect damage, lost
          profit, lost data or what other services charge you, and our total
          liability is limited to what you paid us in the twelve months before.
          Nothing here limits liability that can&apos;t be limited by law, or
          the rights you have as a consumer.
        </p>
      </>
    ),
  },
  {
    id: "changes",
    title: "Changes, law and contact",
    body: (
      <>
        <p>
          We may change these terms, and then the date at the top changes. We
          will say so in the app before a change that matters takes effect. If
          you don&apos;t agree, stop using Flint and delete your account.
        </p>
        {operator.law ? (
          <p>
            The law of {operator.law} applies, together with the consumer rights
            of the country you live in.
          </p>
        ) : null}
        <p>
          Questions? <Contact operator={operator} />
        </p>
        <p>
          The <TextLink href="/privacy">privacy policy</TextLink> says what
          happens with your data.
        </p>
      </>
    ),
  },
];

const TermsPage = () => (
  <LegalPage
    href={TERMS_HREF}
    title="Terms of service"
    updated="22 December 2026"
    summary="Your code stays yours, your model keys are billed by their providers, and the agent can make mistakes, so check its work. The rest is below."
    sections={sectionsFor(getOperator())}
  />
);

export default TermsPage;
