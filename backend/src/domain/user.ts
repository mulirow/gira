export interface UserProfile {
  id: string;
  name: string;
  email: string;
  image: string | null;
  isAdmin: boolean;
  managedCoordinationIds: string[];
}

// Port consumed by services and implemented by the repository.
export interface UserStore {
  findProfile(userId: string): Promise<UserProfile | null>;
  exists(userId: string): Promise<boolean>;
}
