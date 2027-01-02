// pages/api/auth/[...nextauth].js
import NextAuth, { DefaultSession, NextAuthOptions } from "next-auth"
import GoogleProvider from "next-auth/providers/google"
import { PrismaAdapter } from "@next-auth/prisma-adapter"
import { Inngest } from 'inngest'
import {
  prisma,
  areSeedableDecksProvisioned,
  ensureDefaultBookmarksForAllActiveLanguages,
  ensureDefaultDecksAndSeeds,
} from '@/lib'

const inngest = new Inngest({ id: 'Kondo' })

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
    } & DefaultSession["user"];
    userId: string;  // Add userId to the Session interface
  }
}

export const authOptions: NextAuthOptions = {
  session: {
    strategy: "jwt",
  },
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
    }),
  ],
  pages: {
    signIn: '/auth/signin',
    error: '/auth/error',  // Add error page
  },
  callbacks: {
    async signIn({ user }) {
      if (!user.email) return false; 
      const { email } = user
      const existingUser = await prisma.user.findUnique({
        where: { email },
      });
      if (!existingUser) {
        const newUser = await prisma.user.create({
          data: { email, name: user.name },
        });
        user.id = newUser.id;

        // Empty default decks for every language are cheap. Seed *copies*
        // for Japanese only in this request so Vercel does not 504.
        await ensureDefaultBookmarksForAllActiveLanguages(newUser.id);

        const japanese = await prisma.language.findUnique({
          where: { code: 'ja' },
          select: { id: true }
        });

        if (japanese) {
          await prisma.userLanguagePreference.create({
            data: {
              userId: newUser.id,
              languageId: japanese.id
            }
          });
          await ensureDefaultDecksAndSeeds(newUser.id, japanese.id);
        }

        try {
          await inngest.send({
            name: 'user.provision.seed-decks',
            data: {
              userId: newUser.id,
              skipLanguageId: japanese?.id,
            },
          });
        } catch (error) {
          console.error('Failed to enqueue seed provision for other languages', error);
        }
      } else {
        user.id = existingUser.id;
        const preference = await prisma.userLanguagePreference.findUnique({
          where: { userId: existingUser.id },
          select: { languageId: true },
        });
        if (preference) {
          // Returning users: skip the full deck load / seed copy when this
          // language is already provisioned. A language switch (or a newly
          // added language) still provisions because those decks are missing
          // or lack seedProvisionedAt. Failures must not block sign-in.
          try {
            const alreadyProvisioned = await areSeedableDecksProvisioned(
              existingUser.id,
              preference.languageId
            );
            if (!alreadyProvisioned) {
              await ensureDefaultDecksAndSeeds(existingUser.id, preference.languageId);
            }
          } catch (error) {
            console.error('Failed to provision seed decks on sign-in', error);
          }
        }
      }
      return true;
    },
    async session({ session, user, token }) {
      if (token && token.sub) {
        session.userId = token.sub;  // Use token.sub as a fallback for user ID
      } else if (user && user.id) {
        session.userId = user.id;  // Add custom user ID to the session
      }
      return session;
    }
  }
}

export default NextAuth(authOptions)
