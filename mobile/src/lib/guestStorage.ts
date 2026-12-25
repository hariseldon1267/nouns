import { deleteItem } from "@/lib/storage"

// Guests are one-time players whose id and stats live on the server (handoff
// 18); the app keeps nothing about them. Before 2026-12 it kept a guest blob
// and a "logged out" flag under these keys. Such a guest can't be resumed (it
// has no server session), so the keys are just deleted on start-up; remove this
// after a few weeks.
const LEGACY_KEYS = ["guestPlayer", "guestLoggedOut"]

export async function forgetLegacyGuest(): Promise<void> {
  await Promise.all(LEGACY_KEYS.map((key) => deleteItem(key)))
}
