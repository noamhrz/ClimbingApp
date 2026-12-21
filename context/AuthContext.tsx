// context/AuthContext.tsx - WITH COMBINED SESSION VALIDATION
// CLEANED: Debug logs hidden by default
'use client'

import { createContext, useContext, useState, useEffect, ReactNode } from 'react'
import { isActiveUser } from '@/lib/active-users'
import { supabase } from '@/lib/supabaseClient'
import { Session } from '@supabase/supabase-js'
import { useRouter } from 'next/navigation'
import { 
  Role, 
  Permission,
  Feature,
  hasPermission as checkPermission,
  hasFeature as checkFeature,
  canAccessUser as checkCanAccessUser,
  getRoleConfig
} from '@/lib/permissions'

// Debug mode - set to true to see debug logs
const DEBUG = false

// Helper functions for logging
const debugLog = (..._args: any[]) => {}

interface User {
  Email: string
  Name: string
  Role: Role
  Status?: string
}

interface AuthContextType {
  // Users
  currentUser: User | null
  activeUser: User | null
  isImpersonating: boolean
  session: Session | null
  
  // Available users
  availableUsers: User[]
  trainees: User[]
  
  // Actions
  login: (email: string, password: string) => Promise<{ success: boolean; error?: string }>
  logout: () => Promise<void>
  switchToUser: (emailOrUser: string | User) => void
  switchToSelf: () => void
  refreshAvailableUsers: () => Promise<void>
  
  // Permissions
  hasPermission: (permission: Permission) => boolean
  hasFeature: (feature: Feature) => boolean
  canAccessUser: (email: string) => boolean
  
  // Loading
  loading: boolean
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter()
  
  const [currentUser, setCurrentUser] = useState<User | null>(null)

  // "opened the app today" → Users.LastSeenAt (once a day per device), for the coach's
  // "a week without the app" alert. Fire-and-forget: never blocks or breaks anything.
  const seenEmail = currentUser?.Email
  useEffect(() => {
    if (!seenEmail) return
    const key = `last-seen:${seenEmail}`
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' })
    try { if (localStorage.getItem(key) === today) return } catch { /* no storage: ping anyway */ }
    void (async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession()
        if (!session?.access_token) return
        const res = await fetch('/api/seen', { method: 'POST', headers: { Authorization: `Bearer ${session.access_token}` } })
        if (res.ok) { try { localStorage.setItem(key, today) } catch { /* ignore */ } }
      } catch { /* offline: try again next time */ }
    })()
  }, [seenEmail])
  const [activeUser, setActiveUser] = useState<User | null>(null)
  const [availableUsers, setAvailableUsers] = useState<User[]>([])
  const [traineeEmails, setTraineeEmails] = useState<Set<string>>(new Set())
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)

  // ═══════════════════════════════════════════════════════════════════
  // ✅ PART 1: Redirect if session expires (basic check)
  // ═══════════════════════════════════════════════════════════════════
  useEffect(() => {
    if (!loading && !session && !currentUser && typeof window !== 'undefined') {
      const currentPath = window.location.pathname

      if (currentPath !== '/' && currentPath !== '/login') {
        debugLog('🔒 Session expired, redirecting to root')
        router.push('/')
      }
    }
  }, [session, loading, currentUser, router])

  // ═══════════════════════════════════════════════════════════════════
  // ✅ PART 2: Validate session on back/forward navigation only
  // NOTE: visibilitychange intentionally removed — it races with Supabase
  // token refresh on mobile: getSession() returns null mid-refresh,
  // triggering a false logout. onAuthStateChange (PART 3) handles all
  // real session changes reliably, including token refresh.
  // ═══════════════════════════════════════════════════════════════════
  useEffect(() => {
    if (typeof window === 'undefined') return

    const validateSession = async () => {
      if (!currentUser && !activeUser) return

      const { data: { session } } = await supabase.auth.getSession()

      if (!session) {
        debugLog('🔒 Session invalid on navigation, clearing state')
        setCurrentUser(null)
        setActiveUser(null)
        setSession(null)
        setAvailableUsers([])
        setTraineeEmails(new Set())
        localStorage.removeItem('activeUserEmail')

        const currentPath = window.location.pathname
        if (currentPath !== '/' && currentPath !== '/login') {
          router.push('/')
        }
      }
    }

    window.addEventListener('popstate', validateSession)

    return () => {
      window.removeEventListener('popstate', validateSession)
    }
  }, [currentUser, activeUser, router])

  // ═══════════════════════════════════════════════════════════════════
  // ✅ PART 3: Listen to Supabase auth events (handles most cases)
  // ═══════════════════════════════════════════════════════════════════
  useEffect(() => {
    // Get initial session
    supabase.auth.getSession().then(({ data: { session } }) => {
      debugLog('🔐 Initial session:', session?.user?.email)
      setSession(session)
      if (session?.user?.email) {
        loadUser(session.user.email)
      } else {
        setLoading(false)
      }
    })

    // Listen for auth changes (handles logout, token refresh, etc.)
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      debugLog('🔐 Auth state changed:', event, session?.user?.email)
      setSession(session)

      if (event === 'TOKEN_REFRESHED') {
        // JWT silently refreshed — user data is unchanged, skip DB reload
        debugLog('🔄 Token refreshed, skipping loadUser')
        return
      }

      if (session?.user?.email) {
        loadUser(session.user.email)
      } else {
        // SIGNED_OUT or session truly expired
        setCurrentUser(null)
        setActiveUser(null)
        setAvailableUsers([])
        setTraineeEmails(new Set())
        setLoading(false)
      }
    })

    return () => subscription.unsubscribe()
  }, [])

  // ═══════════════════════════════════════════════════════════════════
  // ✅ PART 4: Poll Status — force logout when current user becomes Inactive
  // ═══════════════════════════════════════════════════════════════════
  useEffect(() => {
    if (!currentUser) return

    const email = currentUser.Email

    const checkStatus = async () => {
      const { data } = await supabase
        .from('Users')
        .select('Status')
        .eq('Email', email)
        .single()

      if (data?.Status === 'Inactive') {
        setCurrentUser(null)
        setActiveUser(null)
        setAvailableUsers([])
        setTraineeEmails(new Set())
        localStorage.removeItem('activeUserEmail')
        await supabase.auth.signOut()
      }
    }

    const interval = setInterval(checkStatus, 30000)

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') checkStatus()
    }
    document.addEventListener('visibilitychange', handleVisibility)

    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [currentUser?.Email])

  /**
   * Load user data from Users table
   */
  const loadUser = async (email: string) => {
    try {
      setLoading(true)
      debugLog('🔍 Loading user from Users table:', email)
      
      // Load current user from Users table
      const { data: userData, error: userError } = await supabase
        .from('Users')
        .select('Email, Name, Role')
        .eq('Email', email)
        .maybeSingle()
      
      if (userError && Object.keys(userError).length > 0) {
        // Transient DB/network error — don't sign the user out.
        // They are still authenticated with Supabase; retrying on next navigation is fine.
        console.error('❌ Database error loading user:', userError)
        setLoading(false)
        return
      }
      
      if (!userData) {
        console.error('❌ User not found in Users table:', email)
        debugLog('⚠️ User authenticated but not in Users table')
        alert('שגיאה: המשתמש לא נמצא במערכת. אנא פנה למנהל.')
        await logout()
        return
      }
      
      debugLog('✅ User loaded successfully:', userData)
      setCurrentUser(userData)
      
      // Load available users based on role
      await loadAvailableUsers(userData)
      
      // A link may pick the trainee to view (?as=<email>, e.g. from the coach report emails).
      // Coaches/admins only; the param is then dropped from the address bar.
      const params = new URLSearchParams(window.location.search)
      const asEmail = params.get('as')?.trim()
      if (asEmail) {
        params.delete('as')
        const q = params.toString()
        window.history.replaceState(null, '', window.location.pathname + (q ? `?${q}` : '') + window.location.hash)
        if (userData.Role !== 'user' && asEmail.toLowerCase() !== email.toLowerCase()) localStorage.setItem('activeUserEmail', asEmail)
      }

      // Check if there's a stored active user
      const storedActiveEmail = localStorage.getItem('activeUserEmail')
      if (storedActiveEmail && storedActiveEmail !== email) {
        const { data: activeUserData } = await supabase
          .from('Users')
          .select('Email, Name, Role, Status, IsActive')
          .eq('Email', storedActiveEmail)
          .single()
        
        if (activeUserData && isActiveUser(activeUserData)) {
          setActiveUser(activeUserData)
        } else {
          setActiveUser(userData)
          localStorage.removeItem('activeUserEmail')
        }
      } else {
        setActiveUser(userData)
        localStorage.removeItem('activeUserEmail')
      }
      
    } catch (error) {
      // Network or unexpected error — don't sign the user out.
      console.error('❌ Unexpected error in loadUser:', error)
    } finally {
      setLoading(false)
    }
  }

  /**
   * Load available users based on role
   */
  const loadAvailableUsers = async (user: User) => {
    try {
      if (user.Role === 'admin') {
        // Admin sees ALL users
        const { data, error } = await supabase
          .from('Users')
          .select('Email, Name, Role, Status, IsActive')
          .order('Name')

        if (!error && data) {
          // inactive users are hidden everywhere except the user-management screen
          setAvailableUsers(data.filter(u => u.Email === user.Email || isActiveUser(u)))
        }
      } else if (user.Role === 'coach') {
        // Coach sees their trainees + themselves
        const { data: traineesData, error: traineesError } = await supabase
          .from('CoachTraineesActiveView')
          .select('TraineeEmail, TraineeName, TraineeRole')
          .eq('CoachEmail', user.Email)

        if (!traineesError && traineesData) {
          const emails = traineesData.map(t => t.TraineeEmail)
          const { data: statusData } = emails.length > 0
            ? await supabase.from('Users').select('Email, Status, IsActive').in('Email', emails)
            : { data: [] }
          const statusMap = new Map((statusData || []).map(u => [u.Email, u.Status]))
          const active = new Set((statusData || []).filter(isActiveUser).map(u => u.Email))

          const trainees = traineesData.filter(t => active.has(t.TraineeEmail)).map(t => ({
            Email: t.TraineeEmail,
            Name: t.TraineeName,
            Role: (t.TraineeRole || 'user') as Role,
            Status: statusMap.get(t.TraineeEmail) as string | undefined
          })).sort((a, b) => {
            const aActive = a.Status === 'Active' ? 0 : 1
            const bActive = b.Status === 'Active' ? 0 : 1
            return aActive - bActive
          })

          // permissions still cover every linked trainee; only the lists hide inactive ones
          setTraineeEmails(new Set(traineesData.map(t => t.TraineeEmail)))
          setAvailableUsers([user, ...trainees])
        } else {
          setAvailableUsers([user])
          setTraineeEmails(new Set())
        }
      } else {
        // Regular user - no switching
        setAvailableUsers([])
        setTraineeEmails(new Set())
      }
    } catch (error) {
      console.error('❌ Error loading available users:', error)
      setAvailableUsers([])
    }
  }

  /**
   * Login with email and password
   */
  const login = async (email: string, password: string) => {
    try {
      debugLog('🔐 Attempting login:', email)
      
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      })

      if (error) {
        console.error('❌ Login error:', error.message)
        return { success: false, error: error.message }
      }

      if (!data.session) {
        console.error('❌ No session after login')
        return { success: false, error: 'No session created' }
      }

      debugLog('✅ Login successful:', data.session.user.email)
      
      // Session is set automatically by onAuthStateChange
      // loadUser will be called automatically
      
      return { success: true }
    } catch (error: any) {
      console.error('❌ Unexpected login error:', error)
      return { success: false, error: error.message || 'Unknown error' }
    }
  }

  /**
   * Logout
   */
  const logout = async () => {
    try {
      debugLog('🔐 Logging out...')
      await supabase.auth.signOut()
      localStorage.removeItem('activeUserEmail')
      
      // State is cleared automatically by onAuthStateChange
      debugLog('✅ Logged out')
    } catch (error) {
      console.error('❌ Logout error:', error)
    }
  }

  /**
   * Switch to viewing another user
   */
  const switchToUser = (emailOrUser: string | User) => {
    if (typeof emailOrUser === 'string') {
      const user = availableUsers.find(u => u.Email === emailOrUser)
      if (!user) {
        console.error('❌ User not found:', emailOrUser)
        return
      }
      setActiveUser(user)
      localStorage.setItem('activeUserEmail', user.Email)
      debugLog('🔄 Switched to user:', user.Email)
    } else {
      setActiveUser(emailOrUser)
      localStorage.setItem('activeUserEmail', emailOrUser.Email)
      debugLog('🔄 Switched to user:', emailOrUser.Email)
    }
  }

  /**
   * Switch back to self
   */
  const switchToSelf = () => {
    if (currentUser) {
      setActiveUser(currentUser)
      localStorage.removeItem('activeUserEmail')
      debugLog('🔄 Switched back to self:', currentUser.Email)
    }
  }

  /**
   * Refresh available users
   */
  const refreshAvailableUsers = async () => {
    if (currentUser) {
      await loadAvailableUsers(currentUser)
    }
  }

  /**
   * Check permission
   */
  const hasPermissionCheck = (permission: Permission): boolean => {
    if (!currentUser) return false
    return checkPermission(currentUser.Role, permission)
  }

  /**
   * Check feature
   */
  const hasFeatureCheck = (feature: Feature): boolean => {
    if (!currentUser) return false
    return checkFeature(currentUser.Role, feature)
  }

  /**
   * Check if can access user
   */
  const canAccessUser = (email: string): boolean => {
    if (!currentUser) return false
    
    const result = checkCanAccessUser(currentUser.Role, currentUser.Email, email)
    
    if (result === 'yes') return true
    if (result === 'no') return false
    
    if (result === 'check_db') {
      return traineeEmails.has(email)
    }
    
    return false
  }

  const isImpersonating = currentUser?.Email !== activeUser?.Email

  const value: AuthContextType = {
    currentUser,
    activeUser,
    isImpersonating,
    session,
    availableUsers,
    trainees: availableUsers,
    login,
    logout,
    switchToUser,
    switchToSelf,
    refreshAvailableUsers,
    hasPermission: hasPermissionCheck,
    hasFeature: hasFeatureCheck,
    canAccessUser,
    loading
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// ============================================
// HOOKS
// ============================================

export function useAuth() {
  const context = useContext(AuthContext)
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}

export function useActiveUserEmail() {
  const { activeUser } = useAuth()
  return activeUser?.Email || ''
}

export function usePermission(permission: Permission) {
  const { hasPermission } = useAuth()
  return hasPermission(permission)
}

export function useFeature(feature: Feature) {
  const { hasFeature } = useAuth()
  return hasFeature(feature)
}

export function useRole() {
  const { currentUser } = useAuth()
  return currentUser?.Role
}

export function useRoleConfig() {
  const role = useRole()
  if (!role) return null
  return getRoleConfig(role)
}