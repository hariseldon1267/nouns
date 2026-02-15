export type User = {
  _id: string;
  email: string;
  userName: string;
  rating: number;
  wins?: number;
  losses?: number;
  draws?: number;
  country?: string | null;
};
