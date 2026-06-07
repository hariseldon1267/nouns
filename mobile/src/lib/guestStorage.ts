import { randomUUID } from "expo-crypto"

import { deleteItem, getItem, setItem } from "@/lib/storage"

// RN port of frontend/utils/guestStorage.ts. Same shape and semantics, but
// async (secure storage is async) and using expo-crypto for the UUID since
// Hermes has no global crypto.randomUUID.
const GUEST_KEY = "guestPlayer"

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
}

export function isGuest(userId: string | null): boolean {
  return userId?.startsWith("guest-") ?? false
}
