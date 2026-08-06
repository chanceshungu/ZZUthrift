import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDownIcon } from '../icons'

export default function SelectMenu({
  id,
  value,
  onChange,
  options,
  ariaLabel,
  className = '',
  disabled = false,
  required = false,
}) {
  const rootRef = useRef(null)
  const [open, setOpen] = useState(false)
  const normalized = useMemo(() => options.map(option => (
    typeof option === 'object' ? option : { value: option, label: option }
  )), [options])
  const selectedIndex = Math.max(0, normalized.findIndex(option => String(option.value) === String(value)))
  const [highlighted, setHighlighted] = useState(selectedIndex)
  const selected = normalized[selectedIndex]
  const listId = `${id}-options`

  useEffect(() => {
    if (!open) return
    setHighlighted(selectedIndex)
    const close = event => {
      if (event.key === 'Escape') setOpen(false)
      if (event.type === 'mousedown' && rootRef.current && !rootRef.current.contains(event.target)) setOpen(false)
    }
    document.addEventListener('keydown', close)
    document.addEventListener('mousedown', close)
    return () => {
      document.removeEventListener('keydown', close)
      document.removeEventListener('mousedown', close)
    }
  }, [open, selectedIndex])

  const choose = option => {
    onChange(option.value)
    setOpen(false)
  }

  const onKeyDown = event => {
    if (disabled) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) { setOpen(true); return }
      const direction = event.key === 'ArrowDown' ? 1 : -1
      setHighlighted(index => (index + direction + normalized.length) % normalized.length)
    } else if ((event.key === 'Enter' || event.key === ' ') && open) {
      event.preventDefault()
      choose(normalized[highlighted])
    } else if (event.key === 'Home' && open) {
      event.preventDefault(); setHighlighted(0)
    } else if (event.key === 'End' && open) {
      event.preventDefault(); setHighlighted(normalized.length - 1)
    }
  }

  return (
    <div className={`editorial-select ${className}`.trim()} ref={rootRef} onKeyDown={onKeyDown}>
      <button id={id} type="button" className="editorial-select-trigger" disabled={disabled}
        aria-label={ariaLabel} aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? listId : undefined}
        aria-required={required || undefined} onClick={() => setOpen(current => !current)}>
        <span>{selected?.label || 'Choose an option'}</span>
        <ChevronDownIcon size={17} />
      </button>
      {open && (
        <div className="editorial-select-menu" id={listId} role="listbox" aria-label={ariaLabel}>
          {normalized.map((option, index) => {
            const active = String(option.value) === String(value)
            return (
              <button type="button" role="option" aria-selected={active} key={`${option.value}-${index}`}
                className={(active ? 'selected ' : '') + (highlighted === index ? 'highlighted' : '')}
                onMouseEnter={() => setHighlighted(index)} onClick={() => choose(option)}>
                <span className="editorial-option-index" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
                <span>{option.label}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
