import { imgUrl } from '../api'

// Old listings and drafts only have the original URL. Always keep it as src.
export default function ListingImage({ image, alt = '', sizes, priority = false, width = 800, height = 800 }) {
  const candidates = image.variants?.map(({ url, width }) => `${imgUrl(url)} ${width}w`).join(', ')
  return (
    <img src={imgUrl(image.url)} alt={alt} width={width} height={height}
      srcSet={candidates || undefined} sizes={candidates ? sizes : undefined}
      loading={priority ? 'eager' : 'lazy'} fetchpriority={priority ? 'high' : undefined}
      decoding="async" />
  )
}
