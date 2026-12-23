import { expect, it } from 'vitest'
import { pageTitle } from './page-title'

it('names each page in the browser tab', () => {
  expect(pageTitle('/')).toBe('ZZU Thrift — Coug-to-Coug Marketplace')
  expect(pageTitle('/inbox')).toBe('Inbox | ZZU Thrift')
  expect(pageTitle('/inbox/2')).toBe('Conversation | ZZU Thrift')
  expect(pageTitle('/sell/')).toBe('List an item | ZZU Thrift')
  expect(pageTitle('/listing/8/edit')).toBe('Edit listing | ZZU Thrift')
  expect(pageTitle('/category/dorm')).toBe('Dorm essentials | ZZU Thrift')
  expect(pageTitle('/', 'desk lamp')).toBe('Results for “desk lamp” | ZZU Thrift')
  expect(pageTitle('/nope')).toBe('Page not found | ZZU Thrift')
})
