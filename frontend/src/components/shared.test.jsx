import { render } from '@testing-library/react'
import { axe } from 'jest-axe'
import { describe, expect, it, vi } from 'vitest'
import { ListingForm } from './shared'

describe('Listing form accessibility', () => {
  it('has no detectable accessibility violations', async () => {
    const { container } = render(
      <ListingForm onSubmit={vi.fn()} submitLabel="Publish listing" busy={false} />,
    )
    expect(await axe(container)).toHaveNoViolations()
  })
})
