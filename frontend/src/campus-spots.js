// Positions come from WSU Facilities' public building list (longitude,latitude).
export const MAP_ORIGIN = 'https://wsuadmin.maps.arcgis.com'
export const FULL_MAP = `${MAP_ORIGIN}/apps/instant/basic/index.html?appid=502d2ab6786d42e39dc0996bac872759`

export const CAMPUS_SPOTS = [
  { name: 'CUB', place: 'Compton Union Building', meetAt: 'the CUB (main floor)', at: '-117.16235,46.73104', match: /\bcub\b|compton/i },
  { name: 'Holland Library', place: 'Holland Library', meetAt: 'Holland Library lobby', at: '-117.16405,46.73123', match: /\bholland\b/i },
  { name: 'Chinook', place: 'Chinook Student Center', meetAt: 'Chinook Student Center', at: '-117.16512,46.73274', match: /\bchinook\b(?! village)/i },
  { name: 'Terrell Library', place: 'Terrell Library', meetAt: 'Terrell Library', at: '-117.16349,46.73135', match: /\bterrell lib/i },
  { name: 'Terrell Mall', place: 'Glenn Terrell Mall', meetAt: 'Terrell Mall', at: '-117.16320,46.73063', match: /\bterrell mall\b/i },
]

export const findSpot = text => CAMPUS_SPOTS.find(spot => spot.match.test(text || ''))

// WSU's own app opens with a welcome box every time, so show its map in the plain viewer.
export const mapUrl = ({ at }) =>
  `${MAP_ORIGIN}/apps/instant/basic/index.html?webmap=896b918fe1ca4c7193d08642d3e551e8&center=${at}&level=17&marker=${at}`
