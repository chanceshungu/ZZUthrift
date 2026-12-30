// The server sends UTC times without a time zone. Without the Z, browsers read them as local time.
export const serverDate = value => new Date(/(Z|[+-]\d\d:?\d\d)$/.test(value) ? value : value + 'Z')

export const isToday = value => serverDate(value).toDateString() === new Date().toDateString()

export const sentAt = value => isToday(value)
  ? serverDate(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  : serverDate(value).toLocaleDateString([], { month: 'short', day: 'numeric' })
