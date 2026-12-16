import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import ListingImage from './ListingImage'
import { imgUrl } from '../api'

it('offers actual upload widths and preserves the original URL for older listings', () => {
  const image = { url: '/uploads/full.webp', variants: [
    { width: 400, url: '/uploads/small.webp' }, { width: 800, url: 'https://images.example.org/medium.webp' },
  ] }
  const { rerender } = render(<ListingImage image={image} alt="Book" priority sizes="50vw" />)
  const element = screen.getByAltText('Book')
  expect(element).toHaveAttribute('src', imgUrl(image.url))
  expect(element).toHaveAttribute('srcset', `${imgUrl(image.variants[0].url)} 400w, ${image.variants[1].url} 800w`)
  expect(element).toHaveAttribute('sizes', '50vw')
  expect(element).toHaveAttribute('fetchpriority', 'high')
  expect(element).toHaveAttribute('loading', 'eager')
  rerender(<ListingImage image={{ url: image.url }} alt="Book" sizes="20vw" />)
  expect(element).toHaveAttribute('src', imgUrl(image.url))
  expect(element).not.toHaveAttribute('srcset')
  expect(element).toHaveAttribute('loading', 'lazy')
})
