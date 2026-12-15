import React, { createContext, ReactNode, useContext, useEffect, useMemo, useState } from "react"

import {
  apiFetch,
  getGuestToken,
  login as apiLogin,
  logout as apiLogout,
  refresh,
  register as apiRegister,
  registerGuest as apiRegisterGuest,
  setAccessToken
} from "@/api/client"
import { clearGuestData, createGuest, getGuestData, GuestData } from "@/lib/guestStorage"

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

  // Pull the registered user's profile from the backend (needs a valid access
  // token in memory already).
  const loadRegisteredUser = async (): Promise<void> => {
    const res = await apiFetch("/api/currentUserData", { method: "GET" })
    if (!res.ok) return
    const data = await res.json()
    setState((s) => ({
      ...s,
      isAuthenticated: true,
      isGuest: false,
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
  }

  // Guests hold a signed guest token as their access token, so REST calls that
  // accept guests (e.g. /api/getCurrentGameState for reconnecting) are
  // authenticated as them. Without it a guest's calls all 401.
  const startGuestSession = async (guest: GuestData): Promise<void> => {
    setAccessToken(await getGuestToken(guest.guestId))
    applyGuest(guest)
  }

  const applyGuest = (guest: GuestData): void => {
    setState((s) => ({
      ...s,
      isAuthenticated: true,
      isGuest: true,
      currentUserId: guest.guestId,
      email: `Guest-${guest.guestId.slice(-6)}`,
      userName: `Guest-${guest.guestId.slice(-6)}`,
      country: null,
      stats: { rating: guest.rating, wins: guest.wins, losses: guest.losses, draws: guest.draws }
    }))
  }

  // Bootstrap on launch — mirrors the web app's auth effect: try to mint an
  // access token from the stored refresh token (a registered session wins and
  // any leftover guest is dropped); otherwise fall back to an existing guest.
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const token = await refresh()
      if (cancelled) return
      if (token) {
        await clearGuestData()
        await loadRegisteredUser()
      } else {
        const guest = await getGuestData()
        if (guest) await startGuestSession(guest)
      }
      setState((s) => ({ ...s, ready: true }))
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const value = useMemo<AuthContextValue>(
    () => ({
      ...state,
      login: async (email, password) => {
        const { ok } = await apiLogin(email, password)
        if (ok) {
          await clearGuestData()
          await loadRegisteredUser()
        }
        return ok
      },
      register: async (email, password, userName) => {
        const { ok, data } = await apiRegister(email, password, userName)
        if (ok) {
          await clearGuestData()
          await loadRegisteredUser()
          return { ok: true }
        }
        return { ok: false, error: data?.error || "Registration failed" }
      },
      registerGuest: async (email, password, userName, keepStats) => {
        const guest = await getGuestData()
        // Mirror the web: only send stats when "keep" is chosen; the backend
        // re-verifies them against its own guest record (the guestId is the key).
        const guestStats =
          keepStats && guest
            ? {
                guestId: guest.guestId,
                rating: guest.rating,
                wins: guest.wins,
                losses: guest.losses,
                draws: guest.draws
              }
            : null
        const { ok, data } = await apiRegisterGuest(email, password, userName, guestStats)
        if (ok) {
          await clearGuestData()
          await loadRegisteredUser()
          return { ok: true }
        }
        return { ok: false, error: data?.error || "Registration failed" }
      },
      playAsGuest: async () => {
        const guest = (await getGuestData()) || (await createGuest())
        await startGuestSession(guest)
      },
      logout: async () => {
        await apiLogout()
        setState({ ...initialState, ready: true })
      },
      refreshUserData: async () => {
        if (state.isGuest) {
          const guest = await getGuestData()
          if (guest) applyGuest(guest)
        } else {
          await loadRegisteredUser()
        }
      }
    }),
    [state]
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error("useAuth must be used within AuthProvider")
  return ctx
}
