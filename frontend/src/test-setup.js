import '@testing-library/jest-dom/vitest'
import { expect } from 'vitest'
import { toHaveNoViolations } from 'jest-axe'

expect.extend(toHaveNoViolations)

// jsdom has no layout, so it does not provide element scrolling.
Element.prototype.scrollTo = () => {}

// jsdom has no layout, so these only need to exist.
for (const name of ['IntersectionObserver', 'ResizeObserver']) {
  window[name] ??= class { observe() {} unobserve() {} disconnect() {} }
}
