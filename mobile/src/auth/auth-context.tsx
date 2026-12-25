import React, { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react"

import {
  apiFetch,
  login as apiLogin,
  logout as apiLogout,
  refresh,
  register as apiRegister,
  registerGuest as apiRegisterGuest,
  startGuest
} from "@/api/client"
import { forgetLegacyGuest } from "@/lib/guestStorage"

interface UserStats {
  rating: number
  wins: number
  losses: number
  draws: number
}

interface AuthState {
  ready: boolean // bootstrap finished — gate navigation on this
  isAuthenticated: boolean
  isGuest: boolean
  currentUserId: string | null
  email: string | null
  userName: string | null
  country: string | null
  stats: UserStats
}

interface AuthContextValue extends AuthState {
  login: (email: string, password: string) => Promise<boolean>
  register: (email: string, password: string, userName: string) => Promise<{ ok: boolean; error?: string }>
  registerGuest: (
    email: string,
    password: string,
    userName: string,
    keepStats: boolean
  ) => Promise<{ ok: boolean; error?: string }>
  playAsGuest: () => Promise<void>
  logout: () => Promise<void>
  refreshUserData: () => Promise<void>
}

const defaultStats: UserStats = { rating: 1000, wins: 0, losses: 0, draws: 0 }

const initialState: AuthState = {
  ready: false,
  isAuthenticated: false,
  isGuest: false,
  currentUserId: null,
  email: null,
  userName: null,
  country: null,
  stats: defaultStats
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>(initialState)

  // Pull the signed-in player's profile from the backend (needs a valid access
  // token in memory already). Guests too: the server owns their stats.
  const loadUser = useCallback(async (): Promise<void> => {
    const res = await apiFetch("/api/currentUserData", { method: "GET" })
    if (!res.ok) return
    const data = await res.json()
    setState((s) => ({
      ...s,
      isAuthenticated: true,
      isGuest: !!data.guest,
      currentUserId: data.userId ?? null,
      email: data.email ?? null,
      userName: data.userName ?? null,
      country: data.country ?? null,
      stats: {
        rating: data.rating ?? 1000,
        wins: data.wins ?? 0,
        losses: data.losses ?? 0,
        draws: data.draws ?? 0
      }
    }))
  }, [])

  // Bootstrap on launch: a session (a registered user, or a guest whose
  // browser/app stayed open) resumes through a refresh; otherwise the login
  // screen. A guest from before server-side guests is forgotten.
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        await forgetLegacyGuest()
        const token = await refresh()
        if (cancelled) return
        if (token) await loadUser()
      } catch {
        // A failed request (e.g. the network dropped) must not leave the app on
        // the boot spinner for good: whatever didn't load stays logged out.
      } finally {
        if (!cancelled) setState((s) => ({ ...s, ready: true }))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [loadUser])

  const value = useMemo<AuthContextValue>(
    () => ({
      ...state,
      login: async (email, password) => {
        const { ok } = await apiLogin(email, password)
        if (ok) await loadUser()
        return ok
      },
      register: async (email, password, userName) => {
        const { ok, data } = await apiRegister(email, password, userName)
        if (ok) {
          await loadUser()
          return { ok: true }
        }
        return { ok: false, error: data?.error || "Registration failed" }
      },
      // The guest becomes a registered account; the server carries their stats
      // over from its own record unless keepStats is false.
      registerGuest: async (email, password, userName, keepStats) => {
        const { ok, data } = await apiRegisterGuest(email, password, userName, keepStats)
        if (ok) {
          await loadUser()
          return { ok: true }
        }
        return { ok: false, error: data?.error || "Registration failed" }
      },
      // Always a new guest: guests are one-time players.
      playAsGuest: async () => {
        if (await startGuest()) await loadUser()
      },
      // For a guest this ends the guest for good (the server deletes them).
      logout: async () => {
        await apiLogout()
        setState({ ...initialState, ready: true })
      },
      refreshUserData: loadUser
    }),
    [state, loadUser]
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error("useAuth must be used within AuthProvider")
  return ctx
}
