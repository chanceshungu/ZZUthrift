import { useEffect, useMemo, useRef, useState } from 'react'
import { CheckIcon, ChevronDownIcon, SearchIcon } from '../icons'

export default function MajorPicker({ id, value, onChange, options }) {
  const rootRef = useRef(null)
  const inputRef = useRef(null)
  const [open, setOpen] = useState(false)
  const [highlighted, setHighlighted] = useState(0)
  const selectedValue = options.includes(value)
  const query = selectedValue ? '' : value.trim().toLowerCase()
  const matches = useMemo(() => {
    if (!query) return selectedValue ? [value, ...options.filter(option => option !== value)] : options
    const starts = options.filter(option => option.toLowerCase().startsWith(query))
    const includes = options.filter(option => !option.toLowerCase().startsWith(query) && option.toLowerCase().includes(query))
    return [...starts, ...includes]
  }, [options, query, selectedValue, value])

  useEffect(() => {
    if (!open) return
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
  }, [open])

  useEffect(() => setHighlighted(0), [query])

  const choose = option => {
    onChange(option)
    setOpen(false)
    inputRef.current?.focus()
  }

  const onKeyDown = event => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) setOpen(true)
      if (matches.length) {
        const direction = event.key === 'ArrowDown' ? 1 : -1
        setHighlighted(index => (index + direction + matches.length) % matches.length)
      }
    } else if (event.key === 'Enter' && open && matches[highlighted]) {
      event.preventDefault()
      choose(matches[highlighted])
    }
  }

  return (
    <div className={'major-picker' + (open ? ' open' : '')} ref={rootRef}>
      <SearchIcon size={17} className="major-picker-search" />
      <input ref={inputRef} id={id} value={value} maxLength={120} autoComplete="off"
        role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={`${id}-options`}
        onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onKeyDown={onKeyDown}
        onChange={event => { onChange(event.target.value); setOpen(true) }} placeholder="Search WSU majors" />
      <button type="button" className="major-picker-toggle" tabIndex={-1} aria-label={open ? 'Close majors' : 'Show majors'}
        onClick={() => { setOpen(current => !current); inputRef.current?.focus() }}>
        <ChevronDownIcon size={17} />
      </button>
      {open && (
        <div className="major-picker-menu" id={`${id}-options`} role="listbox" aria-label="WSU majors">
          <div className="major-picker-menu-head"><span>WSU majors</span><b>{matches.length} found</b></div>
          {matches.length ? matches.map((option, index) => (
            <button type="button" role="option" aria-selected={option === value} key={option}
              className={index === highlighted ? 'highlighted' : ''}
              onMouseEnter={() => setHighlighted(index)} onClick={() => choose(option)}>
              <span>{option}</span>{option === value && <CheckIcon size={16} />}
            </button>
          )) : <div className="major-picker-empty">No matching WSU major</div>}
        </div>
      )}
    </div>
  )
}
