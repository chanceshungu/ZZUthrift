// The server sends UTC times without a time zone. Without the Z, browsers read them as local time.
export const serverDate = value => new Date(/(Z|[+-]\d\d:?\d\d)$/.test(value) ? value : value + 'Z')
