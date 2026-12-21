import NextAuth from 'next-auth'
import Credentials from 'next-auth/providers/credentials'
import { authConfig } from '@/lib/auth.config'
import { db } from '@/lib/db'

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      name: 'credentials',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials) {
        const email = credentials?.email
        const password = credentials?.password
        if (typeof email !== 'string' || typeof password !== 'string') return null

        // If DB is unavailable, still allow env-based emergency admin login.
        try {
          const user = await db.user.findUnique({ where: { email } })
          if (user) {
            if (!user.isActive) return null
            const { compare } = await import('bcryptjs')
            const valid = await compare(password, user.password)
            if (!valid) return null
            await db.user
              .update({
                where: { id: user.id },
                data: { lastLoginAt: new Date() },
              })
              .catch(() => {})
            return {
              id: user.id,
              email: user.email,
              name: user.name ?? undefined,
              role: user.role,
            }
          }
        } catch (error) {
          console.error('Admin credential lookup failed:', error)
        }

        const adminEmail = process.env.ADMIN_EMAIL
        const adminPassword = process.env.ADMIN_PASSWORD
        if (
          adminEmail &&
          adminPassword &&
          email === adminEmail &&
          password === adminPassword
        ) {
          return {
            id: 'env-admin',
            email,
            name: 'Admin',
            role: 'ADMIN' as const,
          }
        }

        return null
      },
    }),
  ],
  callbacks: {
    ...authConfig.callbacks,
    async jwt(params) {
      const token = await authConfig.callbacks.jwt(params)
      if (params.user || !token.sub || token.sub === 'env-admin') return token
      try {
        const user = await db.user.findUnique({
          where: { id: token.sub },
          select: { role: true, name: true, email: true, isActive: true },
        })
        // Switched off or deleted: their old sign-in stops working at once. (Only null here ends it: a null
        // session is replaced by the library with one made from the token.)
        if (!user?.isActive) return null
        token.role = user.role
        token.name = user.name
        token.email = user.email
      } catch (err) {
        console.error('[auth] user lookup failed, using the sign-in as it was:', err)
      }
      return token
    },
  },
})
