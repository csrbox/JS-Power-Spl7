/**
 * ============================================================================
 * SPL 7 - AHMEDABAD (Sol Gaam Leva Patidar Unity)
 * Portal Configuration File
 * ============================================================================
 */
window.SPL_CONFIG = {
  // Google Apps Script Web App Deployment URL (/exec)
  APPS_SCRIPT_URL: 'https://script.google.com/macros/s/AKfycbyKEcT8KydBI1x2SuE2UFh4O8dDENJE1H_Dab48_kw2f3M3IgaZfgnMMcFl74VzkJc_/exec',

  // Fast live polling interval in milliseconds (uses Apps Script CacheService RAM)
  POLL_INTERVAL_MS: 2000,

  // Primary dashboard focus team (matches Team Name in Teams sheet)
  FOCUS_TEAM_NAME: 'JS Power',

  // Pre-fixed player cost deductions per team (CR)
  // Akshay = 15 CR, Vishwa = 11 CR (Total Fixed = 26 CR, Opening Auction Purse = 74 CR)
  FIXED_COSTS_BY_TEAM: {
    'JS Power': [15, 11],
    'JS Mavericks': [15, 11],
    'JS COMPANY': [15, 11],
    'T01': [15, 11],
    '1': [15, 11]
  },

  // Event branding
  EVENT_TITLE: 'SPL 7',
  EVENT_CITY: 'AHMEDABAD',
  EVENT_TAGLINE: 'SOL GAAM LEVA PATIDAR UNITY',

  // Default auction rules
  DEFAULT_BUDGET_CR: 100,
  DEFAULT_SQUAD_LIMIT: 14,
  LAKHS_PER_CR: 100
};
