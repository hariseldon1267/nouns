interface GuestData {
  guestId: string
  rating: number
  wins: number
  losses: number
  draws: number
  createdAt: number
}

export const getGuestData = (): GuestData | null => {
  if (typeof window === 'undefined') return null
  const data = localStorage.getItem('guestPlayer')
  return data ? JSON.parse(data) : null
}

export const createGuest = (): GuestData => {
  const guestData: GuestData = {
    guestId: `guest-${crypto.randomUUID()}`,
    rating: 1000,
    wins: 0,
    losses: 0,
    draws: 0,
    createdAt: Date.now()
  }
  localStorage.setItem('guestPlayer', JSON.stringify(guestData))
  return guestData
}

export const updateGuestStats = (updates: Partial<Omit<GuestData, 'guestId' | 'createdAt'>>): void => {
  const data = getGuestData()
  if (data) {
    Object.assign(data, updates)
    localStorage.setItem('guestPlayer', JSON.stringify(data))
  }
}

export const clearGuestData = (): void => {
  localStorage.removeItem('guestPlayer')
}

export const isGuest = (userId: string | null): boolean => {
  return userId?.startsWith('guest-') ?? false
}

export type { GuestData }
