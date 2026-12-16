import { useEffect, useState } from 'react'

// Keep the first invalid control and its explanation together, including custom selects.
export default function useFieldErrors() {
  const [error, setError] = useState(null)
  useEffect(() => {
    if (error) document.getElementById(error.id)?.focus()
  }, [error])

  return {
    show: (id, message) => setError({ id, message }),
    clear: () => setError(null),
    props: id => error?.id === id ? {
      'aria-invalid': true,
      'aria-describedby': `${id}-error`,
      onInput: () => setError(null),
    } : {},
    message: id => error?.id === id && (
      <p className="field-error" id={`${id}-error`} role="alert">{error.message}</p>
    ),
  }
}

// Match the listing API limits in both the create and edit forms.
export function validateItem(form, prefix, errors) {
  if (form.title.trim().length < 3) {
    errors.show(`${prefix}-title`, 'Enter at least 3 characters for the title.')
    return false
  }
  const price = Number(form.price)
  if (form.listing_type === 'sell' && (form.price === '' || !Number.isFinite(price)
    || price < 0 || price > 100000 || Number(price.toFixed(2)) !== price)) {
    errors.show(`${prefix}-price`, 'Enter a price from $0 to $100,000 with up to two decimal places.')
    return false
  }
  return true
}
