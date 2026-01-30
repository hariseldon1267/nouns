export type User = {
  _id: string;
  email: string;
  rating: number;
  wins?: number;
  losses?: number;
  draws?: number;
};
