import type { Metadata } from "next";

import {
  Contact,
  LegalPage,
  TextLink,
  type LegalSection,
} from "@/features/legal/components/legal-page";
import { getOperator, type Operator } from "@/features/legal/lib/operator";
import { socialMetadata } from "@/lib/social-metadata";
import { PRIVACY_HREF } from "@/lib/routes";

import { TRASH_DAYS } from "../../../convex/lib/trashLimits";

const DESCRIPTION = "What Flint keeps about you, why, and who else gets it.";

export const metadata: Metadata = {
  title: "Privacy policy",
  description: DESCRIPTION,
  ...socialMetadata("Privacy policy", DESCRIPTION),
  alternates: { canonical: PRIVACY_HREF },
};

const sectionsFor = (operator: Operator): LegalSection[] => [
  {
    id: "who",
    title: "Who is responsible",
    body: (
      <p>
        {operator.name ? (
          <>
            <strong>{operator.name}</strong> runs this copy of Flint and is
            responsible for the data described here.
          </>
        ) : (
          <>
            Whoever runs this copy of Flint is responsible for the data
            described here.
          </>
        )}{" "}
        Flint is open source, so other people run copies of their own, which
        this policy doesn&apos;t cover.
      </p>
    ),
  },
  {
    id: "what",
    title: "What we keep",
    body: (
      <ul>
        <li>
          <strong>Your account:</strong> your name, email address, profile
          picture and how you sign in.
        </li>
        <li>
          <strong>Your work:</strong> projects, files and their earlier
          versions, threads with the agent, images you attach, the commands the
          agent ran with their output, and a small picture of each
          project&apos;s first page for its card, taken when its preview runs.
          You can remove the picture or turn pictures off in the card&apos;s
          menu.
        </li>
        <li>
          <strong>Your settings:</strong> chosen models, rules, skills and
          preferences. Some are only in your browser.
        </li>
        <li>
          <strong>Keys and tokens you add:</strong> for model providers, tool
          servers, deploys and Figma, the environment variables of your
          projects, and the connection to a database if you add one. They are
          encrypted before they are stored. What is in your database stays
          there: Flint shows it to you, and the agent sends the tables and rows
          it reads to the model you picked.
        </li>
        <li>
          <strong>Usage:</strong> how many tokens each run used and what it cost
          by our estimate, to show it to you and to apply your budget.
        </li>
        <li>
          <strong>Your first steps:</strong> when you first opened Flint, added
          a key, made a project and got a reply. Only the times, to see where
          people get stuck.
        </li>
        <li>
          <strong>Notifications:</strong> if you turn them on, the address your
          browser gets them at, until you turn them off or sign out. If you add
          Slack or Discord, the address of the channel&apos;s webhook,
          encrypted.
        </li>
        <li>
          <strong>Feedback you send:</strong> your message and, unless you
          untick them, the page and browser you were using.
        </li>
        <li>
          <strong>Technical data:</strong> when something breaks we may record
          the error, the page and a replay of the screen with all text and
          pictures hidden. Our hosts also keep ordinary server logs, which can
          include your IP address.
        </li>
      </ul>
    ),
  },
  {
    id: "why",
    title: "What we use it for",
    body: (
      <>
        <p>
          To run Flint for you: to keep your work, answer your prompts, show
          your costs, keep the service safe and fix what breaks. We rely on our
          agreement with you for the first of these, and on our interest in a
          safe and working service for the rest.
        </p>
        <p>
          We don&apos;t sell your data, show ads, or train AI models on your
          code or threads.
        </p>
      </>
    ),
  },
  {
    id: "others",
    title: "Who else gets it",
    body: (
      <>
        <p>These services work for us and only get what they need:</p>
        <ul>
          <li>
            <strong>Convex</strong> stores the data of the app.
          </li>
          <li>
            <strong>Clerk</strong> handles accounts and signing in.
          </li>
          <li>
            <strong>Inngest</strong> runs the agent and GitHub sync in the
            background.
          </li>
          <li>
            <strong>Sentry</strong> receives the error reports described above.
          </li>
          <li>
            <strong>Our web host</strong> serves the app.
          </li>
        </ul>
        <p>These get data because of something you do:</p>
        <ul>
          <li>
            <strong>The model provider you choose</strong> (Google, OpenAI,
            Anthropic, xAI, Groq, DeepSeek or OpenRouter) gets your prompts and
            the code around them, with your own key and under your agreement
            with them. Some free plans, such as Gemini&apos;s, let the provider
            use what you send to improve its products. Models you run yourself
            with Ollama send nothing to a provider. If a project&apos;s owner
            turns on search by meaning, the provider they pick for it gets the
            project&apos;s code, except files that can hold secrets, and the
            questions people ask.
          </li>
          <li>
            <strong>Your browser&apos;s notification service</strong> delivers
            notifications while Flint is closed. The thread&apos;s name and what
            happened are encrypted for your browser.
          </li>
          <li>
            <strong>Slack and Discord</strong> get a message about your runs if
            you add them: the thread&apos;s title, the project&apos;s name, what
            happened and a link.
          </li>
          <li>
            <strong>Firecrawl</strong> gets the search words and page addresses
            when the agent looks something up on the web.
          </li>
          <li>
            <strong>GitHub, Vercel and Netlify</strong> get your project&apos;s
            files when you push or deploy there.
          </li>
          <li>
            <strong>Figma</strong> is asked, with your own token, for the frames
            you link to and the images in them. What it sends is kept with your
            project.
          </li>
          <li>
            <strong>Tool servers</strong> you connect (MCP) get what the agent
            sends to their tools.
          </li>
          <li>
            <strong>StackBlitz and npm</strong> are contacted by your browser
            when you run a preview. Your code runs in your browser, not on our
            servers.
          </li>
          <li>
            <strong>npm</strong> also gets, from our server, the names of a
            project&apos;s packages and what you search for when you open its
            packages.
          </li>
          <li>
            <strong>Your browser&apos;s maker</strong> may process your voice
            when you dictate a message. We only get the text.
          </li>
        </ul>
        <p>
          People you invite to a project see its files, threads and the picture
          on its card, your name and picture, and which file you have open.
          Anyone with a public share link can see that project&apos;s files,
          except those that usually hold secrets.
        </p>
        <p>
          If a project&apos;s owner shares a thread, anyone with its link can
          see the prompts, replies, plans and file changes in it, as they were
          when the link was made or last updated. That includes prompts written
          by other people in the project, without their names. We take out the
          secrets we recognise, and leave out attachments, command output and
          database rows. The page goes away as soon as the owner turns off the
          link or deletes the thread.
        </p>
        <p>
          Some of these services are in other countries, such as the United
          States. We may also have to share data when the law requires it.
        </p>
      </>
    ),
  },
  {
    id: "how-long",
    title: "How long we keep it",
    body: (
      <ul>
        <li>
          Your work stays until you delete it. Deleted projects and threads can
          be restored for {TRASH_DAYS} days, then they are removed for good. You
          can empty that list sooner.
        </li>
        <li>
          When you delete your account we remove your projects, threads, keys,
          settings, usage and the account itself. This starts at once and can
          take a few minutes.
        </li>
        <li>
          What you did in other people&apos;s projects stays in them, without
          your name.
        </li>
        <li>
          Logs, error reports and backups kept by the services above go when
          their own time is up.
        </li>
      </ul>
    ),
  },
  {
    id: "rights",
    title: "Your choices and rights",
    body: (
      <>
        <p>In Settings → Account you can, at any time:</p>
        <ul>
          <li>download all your projects as one file,</li>
          <li>delete projects and threads,</li>
          <li>delete your account with everything in it.</li>
        </ul>
        <p>
          Depending on where you live you can also ask us for a copy of your
          data, to correct it, to limit how we use it, or object to it, and you
          can complain to your data protection authority.
        </p>
      </>
    ),
  },
  {
    id: "cookies",
    title: "Cookies and browser storage",
    body: (
      <p>
        We use cookies only to keep you signed in and to protect the sign-in.
        Your browser also stores preferences, layouts and unsent drafts so they
        are there when you come back. There are no advertising or tracking
        cookies.
      </p>
    ),
  },
  {
    id: "children",
    title: "Children",
    body: (
      <p>
        Flint isn&apos;t meant for children under 16. If you think a child has
        an account, tell us and we will delete it.
      </p>
    ),
  },
  {
    id: "changes",
    title: "Changes and contact",
    body: (
      <>
        <p>
          When this policy changes, the date at the top changes too. We will say
          so in the app before a change that matters to you takes effect.
        </p>
        <p>
          Questions or requests about your data? <Contact operator={operator} />
        </p>
        <p>
          The <TextLink href="/terms">terms of service</TextLink> cover the use
          of Flint itself.
        </p>
      </>
    ),
  },
];

const PrivacyPage = () => (
  <LegalPage
    href={PRIVACY_HREF}
    title="Privacy policy"
    updated="24 December 2026"
    summary="Flint keeps your projects so you can work on them, sends your prompts to the model you choose, and runs your code in your own browser. You can delete all of it whenever you want."
    sections={sectionsFor(getOperator())}
  />
);

export default PrivacyPage;
