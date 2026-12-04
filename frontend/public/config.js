const isLocalhost = ['localhost', '127.0.0.1', '::1'].includes(window.location.hostname)

window.NOVA_MEMO_CONFIG = {
  apiBaseUrl: isLocalhost ? '/api' : 'https://memoportalapi.novabank.ng/api',
  microsoftClientId: '100d2840-b7b2-4bb0-8cff-bcbc562fc91b',
  microsoftAuthority: 'https://login.microsoftonline.com/7d627f09-6d05-4fa2-b3a4-6250ee74b8f1',
  microsoftApiScopes: ['api://100d2840-b7b2-4bb0-8cff-bcbc562fc91b/access_as_user'],
  // Inactivity is measured from meaningful browser input, not API polling.
  // Administrators may override these values at deployment time.
  inactivityTimeoutMinutes: 30,
  inactivityWarningMinutes: 5,
  // Local manual testing uses the same Entra sign-in flow as production.
  demoMode: false
}
