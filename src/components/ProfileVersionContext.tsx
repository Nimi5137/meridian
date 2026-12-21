'use client';

import {
  createContext,
  useContext,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react';

interface ProfileVersionContextValue {
  version: string | null;
  setVersion: Dispatch<SetStateAction<string | null>>;
}

const ProfileVersionContext = createContext<ProfileVersionContextValue | null>(null);

export function ProfileVersionProvider({
  initialVersion,
  children,
}: {
  initialVersion: string | null;
  children: ReactNode;
}) {
  const [version, setVersion] = useState(initialVersion);

  return (
    <ProfileVersionContext.Provider value={{ version, setVersion }}>
      {children}
    </ProfileVersionContext.Provider>
  );
}

export function useProfileVersion() {
  const context = useContext(ProfileVersionContext);
  if (!context) {
    throw new Error('Profile forms must be rendered inside ProfileVersionProvider.');
  }
  return context;
}
