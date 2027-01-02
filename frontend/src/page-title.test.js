import { globSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { pageTitle } from './page-title'

it('names each page in the browser tab', () => {
  expect(pageTitle('/')).toBe('ZZU Thrift | Coug-to-Coug Marketplace')
  expect(pageTitle('/inbox')).toBe('Inbox | ZZU Thrift')
  expect(pageTitle('/inbox/2')).toBe('Conversation | ZZU Thrift')
  expect(pageTitle('/sell/')).toBe('List an item | ZZU Thrift')
  expect(pageTitle('/listing/8/edit')).toBe('Edit listing | ZZU Thrift')
  expect(pageTitle('/marketplace')).toBe('Marketplace | ZZU Thrift')
  expect(pageTitle('/category/dorm')).toBe('Dorm essentials | ZZU Thrift')
  expect(pageTitle('/', 'desk lamp')).toBe('Results for “desk lamp” | ZZU Thrift')
  expect(pageTitle('/nope')).toBe('Page not found | ZZU Thrift')
})

it('keeps long dashes out of the website', () => {
  const files = ['index.html', ...globSync('src/**/*.{js,jsx,css}'), ...globSync('../backend/app/**/*.py')]
  expect(files.length).toBeGreaterThan(50)
  expect(files.filter(file => /[\u2012-\u2015]|&[mn]dash;/.test(readFileSync(file, 'utf8')))).toEqual([])
})
