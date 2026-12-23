import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import PhotoCarousel from './PhotoCarousel'

const open = () => document.querySelector('.photo.open img').getAttribute('src').match(/(\w+)\.webp/)[1]
const wait = ms => act(() => vi.advanceTimersByTime(ms))
let reduced

beforeEach(() => {
  reduced = false
  vi.useFakeTimers()
  vi.stubGlobal('matchMedia', () => ({ matches: reduced }))
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals() })

it('moves to the next photo every three seconds and loops', () => {
  render(<PhotoCarousel />)
  expect(open()).toBe('all')
  wait(3000)
  expect(open()).toBe('clothes')
  for (let turn = 0; turn < 6; turn++) wait(3000)
  expect(open()).toBe('all')
})

it('can be paused and played again', () => {
  render(<PhotoCarousel />)
  fireEvent.click(screen.getByRole('button', { name: 'Pause moving photos' }))
  wait(9000)
  expect(open()).toBe('all')
  fireEvent.click(screen.getByRole('button', { name: 'Play moving photos' }))
  wait(3000)
  expect(open()).toBe('clothes')
})

it('gives a photo picked with an arrow its full three seconds', () => {
  render(<PhotoCarousel />)
  wait(2000)
  fireEvent.click(screen.getByRole('button', { name: 'Previous photo' }))
  expect(open()).toBe('other')
  wait(2000)
  expect(open()).toBe('other')
  wait(1000)
  expect(open()).toBe('all')
})

it('stays still when motion is reduced', () => {
  reduced = true
  render(<PhotoCarousel />)
  wait(9000)
  expect(open()).toBe('all')
  expect(screen.queryByRole('button', { name: /moving photos/ })).toBeNull()
})
