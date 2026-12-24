"use server";

import { signIn, signOut as endSession } from "@/auth";

export async function signInWithGoogle(): Promise<void> {
  await signIn("google", { redirectTo: "/app" });
}

export async function signOut(): Promise<void> {
  await endSession({ redirectTo: "/login" });
}
