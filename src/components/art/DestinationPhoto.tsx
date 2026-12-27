import { Box, Text } from '@chakra-ui/react'
import { type ComponentProps, type SyntheticEvent, useEffect, useState } from 'react'

import type { Photo } from '../../services/api'
import { isEnabled } from '../../services/features'
import { findPhoto } from '../../services/photos'
import { DestinationArt } from './DestinationArt'

type Props = ComponentProps<typeof DestinationArt> & { country?: string; city?: string }

// Ссылка не тегом <a>: картинка стоит внутри кнопок и ссылок-карточек, где вложенный <a> запрещён.
const Credit = ({ href, children }: { href: string; children: string }) => {
  const open = (event: SyntheticEvent) => {
    event.preventDefault()
    event.stopPropagation()
    window.open(href, '_blank', 'noopener,noreferrer')
  }
  return (
    <Box as="span" role="link" tabIndex={0} cursor="pointer" textDecoration="underline" onClick={open}
      onKeyDown={(event: React.KeyboardEvent) => { if (event.key === 'Enter') open(event) }}>
      {children}
    </Box>
  )
}

// Иллюстрация видна всегда, фотография ложится поверх, когда загрузится.
export const DestinationPhoto = ({ country, city, ...art }: Props) => {
  const [photo, setPhoto] = useState<Photo | null>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let active = true
    setPhoto(null)
    setReady(false)
    if (country && isEnabled('photos')) void findPhoto(country, city).then(found => { if (active) setPhoto(found) })
    return () => { active = false }
  }, [country, city])

  return (
    <>
      <DestinationArt {...art} />
      {photo && (
        <>
          <Box as="img" key={photo.url} src={photo.url} alt="" loading="lazy" position="absolute" inset={0}
            w="100%" h="100%" objectFit="cover" opacity={ready ? 1 : 0} transition="opacity .5s"
            onLoad={() => setReady(true)} onError={() => setPhoto(null)} />
          {ready && (
            <Text position="absolute" right={2} bottom="2px" zIndex={3} fontSize="8px" color="white"
              textShadow="0 1px 3px rgba(0,0,0,.8)">
              Фото: <Credit href={photo.authorUrl}>{photo.author}</Credit> / <Credit href={photo.sourceUrl}>Unsplash</Credit>
            </Text>
          )}
        </>
      )}
    </>
  )
}
