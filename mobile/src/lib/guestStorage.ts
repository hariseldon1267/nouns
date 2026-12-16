import { randomUUID } from "expo-crypto"

import { deleteItem, getItem, setItem } from "@/lib/storage"

// RN port of frontend/utils/guestStorage.ts. Same shape and semantics, but
// async (secure storage is async) and using expo-crypto for the UUID since
// Hermes has no global crypto.randomUUID.
const GUEST_KEY = "guestPlayer"
// Set when a guest logs out. The guest record stays (it holds their stats, with
// no lasting copy on the server), but start-up shows the login screen instead of
// resuming them. "Play as guest" clears it and resumes the same guest.
const GUEST_LOGGED_OUT_KEY = "guestLoggedOut"

export interface GuestData {
  guestId: string
  rating: number
  wins: number
  losses: number
  draws: number
  createdAt: number
}

export async function getGuestData(): Promise<GuestData | null> {
  const data = await getItem(GUEST_KEY)
  return data ? (JSON.parse(data) as GuestData) : null
}

export async function createGuest(): Promise<GuestData> {
  const guestData: GuestData = {
    guestId: `guest-${randomUUID()}`,
    rating: 1000,
    wins: 0,
    losses: 0,
    draws: 0,
    createdAt: Date.now()
  }
  await setItem(GUEST_KEY, JSON.stringify(guestData))
  return guestData
}

export async function updateGuestStats(updates: Partial<Omit<GuestData, "guestId" | "createdAt">>): Promise<void> {
  const data = await getGuestData()
  if (data) {
    Object.assign(data, updates)
    await setItem(GUEST_KEY, JSON.stringify(data))
  }
}

export async function clearGuestData(): Promise<void> {
  await deleteItem(GUEST_KEY)
  await deleteItem(GUEST_LOGGED_OUT_KEY)
}

export async function setGuestLoggedOut(loggedOut: boolean): Promise<void> {
  if (loggedOut) await setItem(GUEST_LOGGED_OUT_KEY, "true")
  else await deleteItem(GUEST_LOGGED_OUT_KEY)
}

export async function isGuestLoggedOut(): Promise<boolean> {
  return (await getItem(GUEST_LOGGED_OUT_KEY)) === "true"
}

// What the app opens as on start-up. A registered session wins (any leftover
// guest is dropped); a stored guest resumes unless they logged out; otherwise
// the login screen.
export function startupSession(opts: {
  hasRegisteredSession: boolean
  guest: GuestData | null
  guestLoggedOut: boolean
}): "registered" | "guest" | "login" {
  if (opts.hasRegisteredSession) return "registered"
  if (opts.guest && !opts.guestLoggedOut) return "guest"
  return "login"
}

export function isGuest(userId: string | null): boolean {
  return userId?.startsWith("guest-") ?? false
}
