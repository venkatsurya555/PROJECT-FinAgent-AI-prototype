import React, { createContext, useContext, useEffect, useState } from 'react'
import { api, UserProfile } from '../lib/api'

interface AuthContextValue {
  user: UserProfile | null
  token: string | null
  loading: boolean
  login: (email: string, password: string) => Promise<void>
  register: (payload: {
    email: string
    full_name: string
    password: string
    role_name: string
    department?: string
  }) => Promise<void>
  logout: () => void
  hasRole: (...roles: string[]) => boolean
}

const AuthContext = createContext<AuthContextValue | null>(null)

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(() => {
    const raw = localStorage.getItem('finagent_user')
    try {
      return raw ? JSON.parse(raw) : null
    } catch {
      return null
    }
  })
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('finagent_token'))
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const verify = async () => {
      const saved = localStorage.getItem('finagent_token')
      if (!saved) {
        setLoading(false)
        return
      }
      try {
        const res = await api.get<UserProfile>('/api/auth/me')
        setUser(res.data)
        localStorage.setItem('finagent_user', JSON.stringify(res.data))
      } catch {
        localStorage.removeItem('finagent_token')
        localStorage.removeItem('finagent_user')
        setToken(null)
        setUser(null)
      } finally {
        setLoading(false)
      }
    }
    verify()
  }, [])

  const login = async (email: string, password: string) => {
    const res = await api.post('/api/auth/login', { email, password })
    const { access_token, user: u } = res.data
    localStorage.setItem('finagent_token', access_token)
    localStorage.setItem('finagent_user', JSON.stringify(u))
    setToken(access_token)
    setUser(u)
  }

  const register = async (payload: {
    email: string
    full_name: string
    password: string
    role_name: string
    department?: string
  }) => {
    const res = await api.post('/api/auth/register', payload)
    const { access_token, user: u } = res.data
    localStorage.setItem('finagent_token', access_token)
    localStorage.setItem('finagent_user', JSON.stringify(u))
    setToken(access_token)
    setUser(u)
  }

  const logout = () => {
    localStorage.removeItem('finagent_token')
    localStorage.removeItem('finagent_user')
    setToken(null)
    setUser(null)
  }

  const hasRole = (...roles: string[]) => Boolean(user && roles.includes(user.role_name))

  return (
    <AuthContext.Provider value={{ user, token, loading, login, register, logout, hasRole }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
