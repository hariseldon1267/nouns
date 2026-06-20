import { apiFetch } from "@/api/client"

// Typed client for the backend /api/admin/* endpoints (all gated by the isAdmin
// middleware server-side). Mirrors the calls the web admin pages make.

export interface AdminUser {
  _id: string
  email: string
  userName?: string
  wins: number
  losses: number
  draws: number
  rating: number
  role: "user" | "admin"
  country?: string
}

export interface AdminWord {
  _id: string
  word: string
  description: string
}

export interface WordsPage {
  words: AdminWord[]
  pagination: { currentPage: number; totalPages: number; totalWords: number; limit: number }
}

// Returns true only when the current user is an admin. Used both to gate the
// admin entry point and to guard each admin screen on mount.
export async function checkAdmin(): Promise<boolean> {
  try {
    const res = await apiFetch("/api/admin/check")
    if (!res.ok) return false
    const data = await res.json()
    return data.isAdmin === true
  } catch {
    return false
  }
}

export async function listUsers(): Promise<AdminUser[]> {
  const res = await apiFetch("/api/admin/users")
  if (!res.ok) throw new Error("Failed to fetch users")
  const data = await res.json()
  return data.users || []
}

const WORDS_PER_PAGE = 50

export async function listWords(page: number, search: string): Promise<WordsPage> {
  let path = `/api/admin/words?page=${page}&limit=${WORDS_PER_PAGE}`
  if (search) path += `&search=${encodeURIComponent(search)}`
  const res = await apiFetch(path)
  if (!res.ok) throw new Error("Failed to fetch words")
  return res.json()
}

export async function addWord(word: string, description: string): Promise<{ ok: boolean; error?: string }> {
  const res = await apiFetch("/api/admin/words", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ word, description })
  })
  if (res.ok) return { ok: true }
  const data = await res.json().catch(() => ({}))
  return { ok: false, error: data?.error || "Failed to add word" }
}

export async function deleteWord(id: string): Promise<boolean> {
  const res = await apiFetch(`/api/admin/words/${id}`, { method: "DELETE" })
  return res.ok
}
