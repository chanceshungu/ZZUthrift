import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import CategoryPanels from './CategoryPanels'

const open = () => document.querySelector('.category-panel.open').textContent
const wait = ms => act(() => vi.advanceTimersByTime(ms))
let reduced

beforeEach(() => {
  reduced = false
  vi.useFakeTimers()
  vi.stubGlobal('matchMedia', () => ({ matches: reduced }))
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals() })

it('moves to the next photo every three seconds without changing the category', () => {
  const choose = vi.fn()
  render(<CategoryPanels category="" onChoose={choose} rotate />)
  expect(open()).toBe('All')
  wait(3000)
  expect(open()).toBe('Clothes')
  expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true')
  for (let turn = 0; turn < 6; turn++) wait(3000)
  expect(open()).toBe('All')
  expect(choose).not.toHaveBeenCalled()
})

it('can be paused and played again', () => {
  render(<CategoryPanels category="" onChoose={vi.fn()} rotate />)
  fireEvent.click(screen.getByRole('button', { name: 'Pause moving photos' }))
  wait(9000)
  expect(open()).toBe('All')
  fireEvent.click(screen.getByRole('button', { name: 'Play moving photos' }))
  wait(3000)
  expect(open()).toBe('Clothes')
})

it('waits while a student is using the photos', () => {
  render(<CategoryPanels category="" onChoose={vi.fn()} rotate />)
  act(() => screen.getByRole('button', { name: 'Tech' }).focus())
  wait(9000)
  expect(open()).toBe('Tech')
})

it('stays on a chosen category and stays still when motion is reduced', () => {
  render(<CategoryPanels category="tech" onChoose={vi.fn()} rotate={false} />)
  wait(9000)
  expect(open()).toBe('Tech')
  cleanup()
  reduced = true
  render(<CategoryPanels category="" onChoose={vi.fn()} rotate />)
  wait(9000)
  expect(open()).toBe('All')
  expect(screen.queryByRole('button', { name: /moving photos/ })).toBeNull()
})
