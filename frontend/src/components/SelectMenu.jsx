import { useEffect, useId, useMemo, useRef, useState } from 'react'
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
  ...fieldProps
}) {
  const uid = useId()
  const listId = `${id || uid}-options`
  const trigger = useRef(null)
  const activeOption = useRef(null)
  const [open, setOpen] = useState(false)
  const normalized = useMemo(() => options.map(option => (
    typeof option === 'object' ? option : { value: option, label: option }
  )), [options])
  const selectedIndex = Math.max(0, normalized.findIndex(option => String(option.value) === String(value)))
  const [highlighted, setHighlighted] = useState(selectedIndex)
  const selected = normalized[selectedIndex]

  useEffect(() => {
    if (open) activeOption.current?.scrollIntoView?.({ block: 'nearest', behavior: 'instant' })
  }, [open, highlighted])

  const choose = option => {
    onChange(option.value)
    setOpen(false)
    trigger.current.focus()
  }

  const onKeyDown = event => {
    if (!normalized.length) return
    switch (event.key) {
      case 'Escape':
        if (!open) return
        event.stopPropagation()
        setOpen(false)
        break
      case 'Enter':
      case ' ':
        if (!open) return // Native button activation opens the list.
        choose(normalized[highlighted])
        break
      case 'ArrowDown':
      case 'ArrowUp': {
        const delta = event.key === 'ArrowDown' ? 1 : -1
        setHighlighted(open ? (highlighted + delta + normalized.length) % normalized.length : selectedIndex)
        setOpen(true)
        break
      }
      case 'Home':
      case 'End':
        setOpen(true)
        setHighlighted(event.key === 'Home' ? 0 : normalized.length - 1)
        break
      default:
        return
    }
    event.preventDefault()
  }

  // Focus stays on the combobox while aria-activedescendant follows the highlight.
  return (
    <div className={`editorial-select ${className}`.trim()}>
      <button id={id || uid} ref={trigger} role="combobox" type="button" className="editorial-select-trigger"
        disabled={disabled} aria-label={ariaLabel} aria-expanded={open} aria-controls={listId}
        aria-activedescendant={open && normalized.length ? `${listId}-${highlighted}` : undefined}
        aria-required={required || undefined} {...fieldProps}
        onKeyDown={onKeyDown} onBlur={() => setOpen(false)}
        onClick={() => { trigger.current.focus(); setHighlighted(selectedIndex); setOpen(!open) }}>
        <span>{selected?.label || 'Choose an option'}</span>
        <ChevronDownIcon size={16} />
      </button>
      {/* It stays on the page while closed so it can animate out. */}
      <div className="editorial-select-menu" id={listId} role="listbox" aria-label={open ? ariaLabel : undefined} hidden={!open}
        onMouseDown={event => event.preventDefault()}>
        {normalized.map((option, index) => {
          const active = String(option.value) === String(value)
          return (
            <button type="button" role="option" tabIndex={-1} aria-selected={active} key={option.value}
              ref={index === highlighted ? activeOption : null} id={`${listId}-${index}`}
              className={(active ? 'selected ' : '') + (highlighted === index ? 'highlighted' : '')}
              onMouseEnter={() => setHighlighted(index)} onClick={() => choose(option)}>
              <span className="editorial-option-index" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
              <span>{option.label}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
