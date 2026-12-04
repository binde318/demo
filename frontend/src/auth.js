import { PublicClientApplication } from '@azure/msal-browser'

const config = window.NOVA_MEMO_CONFIG || {}
const clientId = config.microsoftClientId || import.meta.env.VITE_MICROSOFT_CLIENT_ID || '100d2840-b7b2-4bb0-8cff-bcbc562fc91b'
const authority = config.microsoftAuthority || import.meta.env.VITE_MICROSOFT_AUTHORITY || 'https://login.microsoftonline.com/7d627f09-6d05-4fa2-b3a4-6250ee74b8f1'
const configuredScopes = config.microsoftApiScopes || import.meta.env.VITE_MICROSOFT_API_SCOPES
export const demoMode = Boolean(config.demoMode)

export const apiScopes = Array.isArray(configuredScopes) ? configuredScopes : String(configuredScopes || `api://${clientId}/access_as_user`).split(',').map(scope => scope.trim()).filter(Boolean)
export const loginRequest = { scopes: ['openid', 'profile', 'email', ...apiScopes] }
export const msalInstance = demoMode ? null : new PublicClientApplication({ auth: { clientId, authority, redirectUri: window.location.origin, postLogoutRedirectUri: window.location.origin }, cache: { cacheLocation: 'sessionStorage', storeAuthStateInCookie: false } })
export const getUserRoles = account => {
  const roles = account?.idTokenClaims?.roles || account?.idTokenClaims?.role || []
  return Array.isArray(roles) ? roles : [roles].filter(Boolean)
}
