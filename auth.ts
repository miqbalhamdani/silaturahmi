import NextAuth from "next-auth";
import Google from "next-auth/providers/google";

/** Google is the only way in: the first sign-in is also the registration. */
export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [Google],
  pages: { signIn: "/login", error: "/login" },
  callbacks: {
    // Without an adapter user.id is a new UUID on every login, so key data on the stable Google sub.
    jwt({ token, account }) {
      if (account) token.sub = account.providerAccountId;
      return token;
    },
    session({ session, token }) {
      session.user.id = token.sub!;
      return session;
    },
  },
});

/** The signed-in user, or null. */
export async function currentUser() {
  return (await auth())?.user ?? null;
}

export async function currentUserId(): Promise<string | null> {
  return (await currentUser())?.id ?? null;
}
