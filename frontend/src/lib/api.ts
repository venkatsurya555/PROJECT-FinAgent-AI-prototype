import axios from 'axios'

const API_BASE = import.meta.env.VITE_API_BASE_URL || ''

export const api = axios.create({
  baseURL: API_BASE,
  headers: {
    'Content-Type': 'application/json',
  },
})

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('finagent_token')
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401 && !window.location.pathname.startsWith('/login')) {
      localStorage.removeItem('finagent_token')
      localStorage.removeItem('finagent_user')
      window.location.href = '/login'
    }
    return Promise.reject(error)
  }
)

export interface UserProfile {
  id: number
  email: string
  full_name: string
  role_name: string
  permissions: string[]
  department: string
  is_active: boolean
  created_at: string
}
