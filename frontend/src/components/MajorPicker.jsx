import { useEffect, useMemo, useRef, useState } from 'react'
import { CheckIcon, ChevronDownIcon } from '../icons'

export default function MajorPicker({ id, value, onChange, options }) {
  const rootRef = useRef(null)
  const inputRef = useRef(null)
  const activeOption = useRef(null)
  const menuRef = useRef(null)
  const mouseAt = useRef('')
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
  useEffect(() => {
    if (open) activeOption.current?.scrollIntoView?.({ block: 'nearest', behavior: 'instant' })
  }, [open, highlighted])
  useEffect(() => {
    mouseAt.current = ''
    if (open) menuRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [open])

  const choose = option => {
    onChange(option)
    setOpen(false)
    inputRef.current?.focus()
  }

  // Browsers also report a move when the page scrolls under a still mouse, so compare where it was.
  const onMouseMove = (event, index) => {
    const at = `${event.clientX} ${event.clientY}`
    if (mouseAt.current && mouseAt.current !== at) setHighlighted(index)
    mouseAt.current = at
  }

  const onKeyDown = event => {
    if (event.key === 'Tab') setOpen(false)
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
      <input ref={inputRef} id={id} value={value} maxLength={120} autoComplete="off"
        role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={`${id}-options`}
        aria-activedescendant={open && matches[highlighted] ? `${id}-option-${highlighted}` : undefined}
        onClick={() => setOpen(true)} onKeyDown={onKeyDown}
        onChange={event => { onChange(event.target.value); setOpen(true) }} placeholder="Search WSU majors" />
      <button type="button" className="major-picker-toggle" tabIndex={-1} aria-label={open ? 'Close majors' : 'Show majors'}
        onMouseDown={event => event.preventDefault()}
        onClick={() => { inputRef.current?.focus(); setOpen(!open) }}>
        <ChevronDownIcon size={16} />
      </button>
      {open && (
        <div ref={menuRef} className="major-picker-menu" onMouseDown={event => event.preventDefault()}>
          <div className="major-picker-menu-head"><span>WSU majors</span><b>{matches.length} found</b></div>
          {matches.length ? <div id={`${id}-options`} role="listbox" aria-label="WSU majors">{matches.map((option, index) => (
            <button type="button" role="option" aria-selected={option === value} tabIndex={-1} key={option}
              id={`${id}-option-${index}`} ref={index === highlighted ? activeOption : null}
              className={index === highlighted ? 'highlighted' : ''}
              onMouseMove={event => onMouseMove(event, index)} onClick={() => choose(option)}>
              <span>{option}</span>{option === value && <CheckIcon size={16} />}
            </button>
          ))}</div> : <div id={`${id}-options`} role="status" className="major-picker-empty">No matching WSU major</div>}
        </div>
      )}
    </div>
  )
}
