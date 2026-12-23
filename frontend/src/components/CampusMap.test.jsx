import { readFileSync } from 'node:fs'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { axe } from 'jest-axe'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { findSpot, MAP_ORIGIN } from '../campus-spots'
import CampusMap, { CampusMapButton } from './CampusMap'

const map = () => screen.queryByTitle(/^Map of/)

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
})
afterEach(cleanup)

it('contacts the map provider only after a student asks for the map', async () => {
  const { container } = render(<CampusMap />)
  fireEvent.click(screen.getByRole('button', { name: 'Chinook' }))
  expect(map()).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Show the map' }))
  expect(map()).toHaveAttribute('title', 'Map of Chinook Student Center')
  expect(new URL(map().src).origin).toBe(MAP_ORIGIN)
  expect(map()).toHaveAttribute('referrerpolicy', 'no-referrer')
  // jsdom cannot load the map, so check only our side of the frame.
  expect(await axe(container, { iframes: false })).toHaveNoViolations()
})

it('moves the marker when another spot is chosen', () => {
  render(<CampusMap />)
  fireEvent.click(screen.getByRole('button', { name: 'Show the map' }))
  const before = new URL(map().src).searchParams.get('marker')
  fireEvent.click(screen.getByRole('button', { name: 'Holland Library' }))
  expect(new URL(map().src).searchParams.get('marker')).not.toBe(before)
})

it('opens a dialog on the listed meetup spot and closes again', () => {
  render(<CampusMapButton spot={findSpot('Chinook front desk')} />)
  expect(map()).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'See it on the map' }))
  expect(map()).toHaveAttribute('title', 'Map of Chinook Student Center')
  fireEvent.click(screen.getByRole('button', { name: 'Close map' }))
  expect(map()).toBeNull()
})

it('does not claim to show a meetup spot it cannot place', () => {
  render(<CampusMapButton spot={findSpot('Southside residence halls')} />)
  expect(screen.queryByRole('button', { name: 'See it on the map' })).toBeNull()
  expect(screen.getByRole('button', { name: 'See safe meetup spots' })).toBeVisible()
})

it('recognizes only the spots it can place', () => {
  expect(findSpot('the CUB (main floor)').name).toBe('CUB')
  expect(findSpot('Holland Library lobby').name).toBe('Holland Library')
  expect(findSpot('Terrell Library').name).toBe('Terrell Library')
  expect(findSpot('Terrell Mall').name).toBe('Terrell Mall')
  expect(findSpot('the Stadium Way Starbucks')).toBeUndefined()
  expect(findSpot('Cubby storage')).toBeUndefined()
  expect(findSpot(null)).toBeUndefined()
})

it('is allowed by every host security policy, and nothing else is', () => {
  for (const file of ['public/_headers', 'nginx.conf', 'vercel.json', '../backend/app/site.py']) {
    expect(readFileSync(file, 'utf8').match(/frame-src ([^;]+);/)?.[1], file).toBe(MAP_ORIGIN)
  }
})
