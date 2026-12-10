import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import type { User } from '@/types'
import { authApi } from '@/lib/api'

interface AuthStore {
  user: User | null
  token: string | null
  isAuthenticated: boolean
  /** Epoch ms. The session is dropped when it passes. */
  expiresAt: number | null
  isLoading: boolean
  error: string | null

  login: (identifier: string, password: string) => Promise<void>
  register: (username: string, email: string, password: string, displayName: string) => Promise<void>
  logout: () => void
  checkSession: () => void
  updateUser: (updates: Partial<User>) => void
  clearError: () => void
}

const errorMessage = (err: unknown, fallback: string) =>
  err instanceof Error && err.message ? err.message : fallback

export const useAuthStore = create<AuthStore>()(
  persist(
    (set, get) => ({
      user: null,
      token: null,
      isAuthenticated: false,
      expiresAt: null,
      isLoading: false,
      error: null,

      login: async (identifier, password) => {
        set({ isLoading: true, error: null })
        try {
          const { data } = await authApi.login(identifier, password)
          set({
            user: data.user,
            token: data.token,
            expiresAt: data.expiresAt,
            isAuthenticated: true,
            isLoading: false
          })
        } catch (err: unknown) {
          set({ error: errorMessage(err, 'Login failed'), isLoading: false })
          throw err
        }
      },

      register: async (username, email, password, displayName) => {
        set({ isLoading: true, error: null })
        try {
          const { data } = await authApi.register({ username, email, password, displayName })
          set({
            user: data.user,
            token: data.token,
            expiresAt: data.expiresAt,
            isAuthenticated: true,
            isLoading: false
          })
        } catch (err: unknown) {
          set({ error: errorMessage(err, 'Registration failed'), isLoading: false })
          throw err
        }
      },

      logout: () => {
        set({ user: null, token: null, expiresAt: null, isAuthenticated: false, error: null })
      },

      checkSession: () => {
        const { isAuthenticated, expiresAt } = get()
        if (isAuthenticated && expiresAt && Date.now() > expiresAt) get().logout()
      },

      // The content record is written by usersApi.updateProfile; this keeps the
      // session copy (and its persisted blob) in step with it.
      updateUser: (updates) => {
        set((state) => ({ user: state.user ? { ...state.user, ...updates } : null }))
      },

      clearError: () => set({ error: null })
    }),
    {
      name: 'crail-auth',
      // localStorage: a new tab stays signed in. Access is only through
      // lib/storage.ts accessors.
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        token: state.token,
        user: state.user,
        isAuthenticated: state.isAuthenticated,
        expiresAt: state.expiresAt
      })
    }
  )
)
