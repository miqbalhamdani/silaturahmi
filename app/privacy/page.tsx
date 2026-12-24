import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

export const metadata: Metadata = { title: "Privacy policy — Silaturahmi" };

const contact = "miqbalh94@gmail.com";
const h2 = "mt-8 font-display text-xl";
const link = "underline underline-offset-4";

export default function PrivacyPage() {
  return (
    <main className="h-full overflow-y-auto px-6 py-12">
      <div className="mx-auto w-full max-w-2xl space-y-3 leading-relaxed">
        <Link href="/" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft aria-hidden className="size-4" />
          Back
        </Link>
        <h1 className="font-display text-3xl">Privacy policy</h1>
        <p className="text-sm text-muted-foreground">In effect since 24 December 2026</p>
        <p>
          Silaturahmi (silaturahmi.jadigampang.com) is a family tree you build together. This page says what we store,
          what it is for, and how to have it deleted.
        </p>

        <h2 className={h2}>Your Google account</h2>
        <p>
          When you sign in with Google we receive your Google account ID, name, email address and profile picture (the
          scopes openid, email and profile). The account ID is stored in our database to link your families and edits to
          you. Your name, email and picture address stay in the encrypted session cookie in your own browser, and are
          only used to show who is signed in.
        </p>
        <p>
          Our use of information received from Google APIs follows the{" "}
          <a className={link} href="https://developers.google.com/terms/api-services-user-data-policy">
            Google API Services User Data Policy
          </a>
          , including the Limited Use requirements.
        </p>

        <h2 className={h2}>What you add to a family</h2>
        <p>
          We store the names, birth and death years, gender, short bios, photos and relationships that you and others
          enter, and a history of every change so that the owner can undo it. The demo tree on the home page is not
          saved.
        </p>
        <p>
          <strong>Anyone who has a family&apos;s link can view and edit that family</strong>, without signing in. The
          owner can replace the link in the family settings; the old link then stops working. Please add living people
          only if they agree.
        </p>

        <h2 className={h2}>Visitors</h2>
        <p>
          To limit abuse, each change is stored with a one-way code made from the visitor&apos;s IP address. The IP
          address itself is not stored in our database. There are no ads, analytics or third-party trackers.
        </p>

        <h2 className={h2}>Where data is kept</h2>
        <p>
          The database is hosted by Neon in Singapore. The site runs on our own server and is delivered through
          Cloudflare. We do not sell your data or share it with anyone else.
        </p>

        <h2 className={h2}>Deleting data</h2>
        <p>
          To delete a family, a person including their history, or everything linked to your account, email{" "}
          <a className={link} href={`mailto:${contact}`}>
            {contact}
          </a>
          . Questions about this policy go to the same address. Changes will be announced on this page.
        </p>
      </div>
    </main>
  );
}
