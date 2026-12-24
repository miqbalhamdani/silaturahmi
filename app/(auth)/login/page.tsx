import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUserId } from "@/auth";
import { GoogleButton } from "../auth-ui";

export const metadata: Metadata = {
  title: "Sign in — Silaturahmi",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  if (await currentUserId()) redirect("/app");
  // Auth.js puts an error code here; the text is ours, never the query's.
  const { error } = await searchParams;

  return (
    <div>
      <h1 className="font-display text-4xl text-[#2c2418]">Welcome</h1>
      <p className="mt-3 mb-8 text-[#6b5f4e]">
        Sign in with your Google account to map your family story. New here? The same button creates your account.
      </p>
      <GoogleButton />
      {error && (
        <p role="alert" className="mt-4 text-sm text-[#c1694f]">
          Could not sign in with Google. Try again.
        </p>
      )}
      <Link href="/privacy" className="mt-6 inline-block text-sm text-[#6b5f4e] underline underline-offset-4">
        Privacy policy
      </Link>
    </div>
  );
}
