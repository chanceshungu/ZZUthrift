// Keep these in step with REASONS in backend/app/site_alerts.py, which names them in the report email.
export const REASONS = {
  scam: 'Scam, fraud or spam',
  harassment: 'Bullying or harassment',
  threats: 'Threats or violence',
  sexual: 'Nudity or sexual content',
  self_harm: 'Someone may be in danger',
  prohibited: 'Item that isn’t allowed',
  misleading: 'Fake or misleading',
  impersonation: 'Pretending to be someone else',
  copyright: 'Uses someone else’s work',
  other: 'Something else',
}

const ITEM = ['scam', 'prohibited', 'misleading', 'sexual', 'harassment', 'copyright', 'other']

export const TARGETS = {
  message: { name: 'message', reasons: ['scam', 'harassment', 'threats', 'sexual', 'self_harm', 'prohibited', 'other'] },
  user: { name: 'profile', reasons: ['scam', 'harassment', 'threats', 'impersonation', 'sexual', 'self_harm', 'other'] },
  listing: { name: 'listing', reasons: ITEM },
  wanted: { name: 'post', reasons: ITEM },
}
