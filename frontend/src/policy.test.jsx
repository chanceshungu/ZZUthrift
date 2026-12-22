import { readFileSync } from 'node:fs'
import { cleanup, render } from '@testing-library/react'
import { axe } from 'jest-axe'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it } from 'vitest'
import Legal from './pages/Legal'
import { termsVersion } from './policy'

afterEach(cleanup)

it('asks for the same terms version as the server', () => {
  expect(readFileSync('../backend/app/auth.py', 'utf8')).toContain(`TERMS_VERSION = "${termsVersion}"`)
})

// This copy proves what people agreed to. After launch, never update an accepted
// version. Change termsVersion instead, and the test writes a new file.
it('matches the archived text for this version', async () => {
  const { container } = render(<MemoryRouter><Legal /></MemoryRouter>)
  const text = [...container.querySelectorAll('h1, h2, h3, p, li')].map(node => node.textContent.replace(/\s+/g, ' ').trim()).join('\n\n')
  await expect(`${text}\n`).toMatchFileSnapshot(`../../docs/policies/${termsVersion}.txt`)
  expect(await axe(container)).toHaveNoViolations()
})

it('ships only dependencies with reviewed licenses', () => {
  const { packages } = JSON.parse(readFileSync('package-lock.json', 'utf8'))
  const allowed = ['MIT', 'ISC', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD', 'OFL-1.1']
  const unreviewed = Object.entries(packages)
    .filter(([path, item]) => path && !item.dev && !item.devOptional && !allowed.includes(item.license))
    .map(([path, item]) => `${path}: ${item.license}`)
  expect(unreviewed).toEqual([])
})
