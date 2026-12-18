import React, { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react"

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
import {
  clearGuestData,
  createGuest,
  getGuestData,
  GuestData,
  isGuestLoggedOut,
  setGuestLoggedOut,
  startupSession
} from "@/lib/guestStorage"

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
  const loadRegisteredUser = useCallback(async (): Promise<void> => {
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
  }, [])

  const applyGuest = useCallback((guest: GuestData): void => {
    setState((s) => ({
      ...s,
      isAuthenticated: true,
      isGuest: true,
      currentUserId: guest.guestId,
      email: null,
      userName: `Guest-${guest.guestId.slice(-6)}`,
      country: null,
      stats: { rating: guest.rating, wins: guest.wins, losses: guest.losses, draws: guest.draws }
    }))
  }, [])

  // Guests hold a signed guest token as their access token, so REST calls that
  // accept guests (e.g. /api/getCurrentGameState for reconnecting) are
  // authenticated as them. Without it a guest's calls all 401.
  const startGuestSession = useCallback(
    async (guest: GuestData): Promise<void> => {
      setAccessToken(await getGuestToken(guest.guestId))
      applyGuest(guest)
    },
    [applyGuest]
  )

  // Bootstrap on launch: try to mint an access token from the stored refresh
  // token (a registered session wins and any leftover guest is dropped);
  // otherwise resume a stored guest, unless that guest logged out.
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const token = await refresh()
        if (cancelled) return
        const guest = token ? null : await getGuestData()
        const session = startupSession({
          hasRegisteredSession: !!token,
          guest,
          guestLoggedOut: await isGuestLoggedOut()
        })
        if (session === "registered") {
          await clearGuestData()
          await loadRegisteredUser()
        } else if (session === "guest" && guest) {
          await startGuestSession(guest)
        }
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
  }, [loadRegisteredUser, startGuestSession])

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
      // Resumes the stored guest (and their stats) if there is one, even after
      // they logged out; otherwise creates a new guest.
      playAsGuest: async () => {
        const guest = (await getGuestData()) || (await createGuest())
        await setGuestLoggedOut(false)
        await startGuestSession(guest)
      },
      logout: async () => {
        // Keep a guest's record (it is their stats) but don't resume it on start-up.
        if (state.isGuest) await setGuestLoggedOut(true)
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
    [state, applyGuest, loadRegisteredUser, startGuestSession]
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error("useAuth must be used within AuthProvider")
  return ctx
}
