// Shared shapes used across the app. Mirrors frontend/types/user.ts.
export interface OnlineUser {
  _id: string
  userName: string
  rating: number
  wins?: number
  losses?: number
  draws?: number
  country?: string | null
}
